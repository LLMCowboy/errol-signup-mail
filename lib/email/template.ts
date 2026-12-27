// Email templates come from two places, in this order:
//
//   1. the `templates` table, which the OS edits in the browser (and Claude
//      edits through the admin API);
//   2. the markdown files in content/emails/, which seed that table and remain
//      the fallback for any key not in it.
//
// A file looks like:
//
//   ---
//   subject: You're in. Here is everything for the book club.
//   preheader: When we meet, where, and how to get the book for free.
//   ---
//   {{greeting}}
//   ...
//
// Tokens look like {{first_name}}. The full list is in lib/email/vars.ts. An
// unknown token is left in place on purpose, so a typo shows up in the test
// send instead of silently disappearing.
import fs from 'node:fs'
import path from 'node:path'
import { marked } from 'marked'
import { db, dbConfigured, type TemplateRow } from '@/lib/db'
import { plainText, wrapLetter } from '@/lib/email/letter'

export type TemplateFile = { name: string; meta: Record<string, string>; body: string }
export type ResolvedTemplate = { key: string; subject: string; preheader: string; body: string; source: 'db' | 'file'; updated_at?: string }
export type Rendered = { subject: string; preheader: string; html: string; text: string }

const NAME_RE = /^[a-z0-9][a-z0-9-]*$/
const DIR = path.join(process.cwd(), 'content', 'emails')

export function listFileTemplates(): string[] {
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

export function loadFileTemplate(name: string): TemplateFile | null {
  if (!isTemplateName(name)) return null
  let raw: string
  try {
    raw = fs.readFileSync(path.join(DIR, `${name}.md`), 'utf8')
  } catch {
    return null
  }
  return { name, ...parseFrontMatter(raw) }
}

/** Database first, file second, null when neither has it. */
export async function resolveTemplate(name: string): Promise<ResolvedTemplate | null> {
  if (!isTemplateName(name)) return null
  if (dbConfigured()) {
    const r = await db().from('templates').select('*').eq('key', name).maybeSingle()
    if (r.error) throw new Error(`templates read: ${r.error.message}`)
    const row = r.data as TemplateRow | null
    if (row) return { key: row.key, subject: row.subject, preheader: row.preheader ?? '', body: row.body_md, source: 'db', updated_at: row.updated_at }
  }
  const f = loadFileTemplate(name)
  if (!f) return null
  return { key: name, subject: f.meta.subject ?? name, preheader: f.meta.preheader ?? '', body: f.body, source: 'file' }
}

/** Every key known: database rows plus files, with where each one currently comes from. */
export async function listTemplates(): Promise<Array<{ key: string; source: 'db' | 'file'; subject: string; updated_at?: string }>> {
  const out = new Map<string, { key: string; source: 'db' | 'file'; subject: string; updated_at?: string }>()
  for (const key of listFileTemplates()) {
    const f = loadFileTemplate(key)
    out.set(key, { key, source: 'file', subject: f?.meta.subject ?? key })
  }
  if (dbConfigured()) {
    const r = await db().from('templates').select('key,subject,updated_at').order('key')
    if (!r.error) for (const row of (r.data ?? []) as Array<Pick<TemplateRow, 'key' | 'subject' | 'updated_at'>>) out.set(row.key, { key: row.key, source: 'db', subject: row.subject, updated_at: row.updated_at })
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key))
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

export async function renderParts(t: { subject: string; preheader: string; body: string }, vars: Record<string, string>): Promise<Rendered> {
  const subject = substitute(t.subject, vars).replace(/\s+/g, ' ').trim()
  const preheader = substitute(t.preheader, vars).trim()
  const bodyMd = substitute(t.body.trim(), vars)
  const footMd = substitute(footerMarkdown(vars), vars)
  const bodyHtml = await marked.parse(bodyMd)
  const footHtml = await marked.parse(footMd)
  const html = wrapLetter(bodyHtml, footHtml, { preheader, wordmark: vars.site_name })
  const text = `${plainText(bodyMd)}\n\n--\n${plainText(footMd)}`
  return { subject, preheader, html, text }
}

export async function renderEmail(name: string, vars: Record<string, string>): Promise<Rendered> {
  const t = await resolveTemplate(name)
  if (!t) throw new Error(`template not found: ${name} (not in the templates table, no content/emails/${name}.md)`)
  return renderParts(t, vars)
}
