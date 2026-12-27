// Email templates are markdown files in content/emails/, with a small front
// matter block:
//
//   ---
//   subject: You're in. Here is everything for the book club.
//   preheader: When we meet, where, and how to get the book for free.
//   ---
//   {{greeting}}
//   ...
//
// Tokens look like {{first_name}}. The full list is in lib/email/vars.ts and
// in CLAUDE.md. An unknown token is left in place on purpose, so a typo shows
// up in the test send instead of silently disappearing.
import fs from 'node:fs'
import path from 'node:path'
import { marked } from 'marked'
import { plainText, wrapLetter } from '@/lib/email/letter'

export type TemplateFile = { name: string; meta: Record<string, string>; body: string }
export type Rendered = { subject: string; preheader: string; html: string; text: string }

const NAME_RE = /^[a-z0-9][a-z0-9-]*$/
const DIR = path.join(process.cwd(), 'content', 'emails')

export function listTemplates(): string[] {
  try {
    return fs
      .readdirSync(DIR)
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.slice(0, -3))
      .sort()
  } catch {
    return []
  }
}

export function isTemplateName(v: unknown): v is string {
  return typeof v === 'string' && NAME_RE.test(v) && v.length <= 80
}

export function parseFrontMatter(raw: string): { meta: Record<string, string>; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return { meta: {}, body: raw }
  const meta: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i === -1) continue
    const k = line.slice(0, i).trim()
    let v = line.slice(i + 1).trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
    if (k) meta[k] = v
  }
  return { meta, body: raw.slice(m[0].length) }
}

export function loadTemplate(name: string): TemplateFile {
  if (!isTemplateName(name)) throw new Error(`bad template name: ${String(name)}`)
  const file = path.join(DIR, `${name}.md`)
  let raw: string
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch {
    throw new Error(`template not found: content/emails/${name}.md`)
  }
  return { name, ...parseFrontMatter(raw) }
}

const TOKEN_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi

export function substitute(s: string, vars: Record<string, string>): string {
  return s.replace(TOKEN_RE, (whole, key: string) => (Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : whole))
}

export function unresolvedTokens(s: string): string[] {
  const out = new Set<string>()
  for (const m of s.matchAll(TOKEN_RE)) out.add(m[1])
  return [...out]
}

// The footer is added in code, not left to the copy, so every email carries
// the postal address and a working unsubscribe link even after an edit.
function footerMarkdown(vars: Record<string, string>): string {
  const why = vars.offer_title
    ? `You are getting this because you signed up for ${vars.offer_title} at ${vars.site_host}.`
    : `You are getting this because you gave me your email at ${vars.site_host}.`
  const postal = vars.postal_address ? `${vars.postal_address}  \n` : ''
  return `${postal}${why} [Unsubscribe]({{unsubscribe_url}})`
}

export async function renderEmail(name: string, vars: Record<string, string>): Promise<Rendered> {
  const t = loadTemplate(name)
  const subject = substitute(t.meta.subject ?? name, vars).replace(/\s+/g, ' ').trim()
  const preheader = substitute(t.meta.preheader ?? '', vars).trim()
  const bodyMd = substitute(t.body.trim(), vars)
  const footMd = substitute(footerMarkdown(vars), vars)
  const bodyHtml = await marked.parse(bodyMd)
  const footHtml = await marked.parse(footMd)
  const html = wrapLetter(bodyHtml, footHtml, { preheader, wordmark: vars.site_name })
  const text = `${plainText(bodyMd)}\n\n--\n${plainText(footMd)}`
  return { subject, preheader, html, text }
}
