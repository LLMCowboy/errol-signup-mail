// The HTML wrapper around every email: a readable column, a small wordmark,
// the body, a rule, a small footer. No background colours (dark mode inverts
// them), no external stylesheet, no tracking pixels, no images of its own.
//
// Styles are written inline on each tag as well as in <style>, because Gmail
// and Outlook each drop one of the two in some configuration. Inline wins.
import { site } from '@/config/site'

const FONT = "Georgia, 'Times New Roman', Times, serif"
const UI = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const TEXT = '#111111'
const MUTED = '#6b6b6b'
const FOOT = '#777777'
const RULE = '#e5e5e5'

const P = `margin:0 0 18px;font-family:${FONT};font-size:18px;line-height:1.6;color:${TEXT};`
const P_FOOT = `margin:0 0 10px;font-family:${UI};font-size:12px;line-height:1.5;color:${FOOT};`
const A = `color:${site.accent};text-decoration:underline;`
const IMG = `display:block;max-width:100%;height:auto;border:0;border-radius:4px;margin:18px 0;`
const H2 = `margin:24px 0 8px;font-family:${FONT};font-size:26px;font-weight:400;line-height:1.25;color:${TEXT};`
const H3 = `margin:0 0 18px;font-family:${UI};font-size:14px;font-weight:400;line-height:1.4;color:${MUTED};`
const HR = `border:0;border-top:1px solid ${RULE};margin:28px 0;height:0;`
const LIST = `margin:0 0 18px 22px;padding:0;font-family:${FONT};font-size:18px;line-height:1.6;color:${TEXT};`
const QUOTE = `margin:0 0 18px;padding:0 0 0 16px;border-left:3px solid ${RULE};font-family:${FONT};font-size:18px;line-height:1.6;color:${TEXT};`

function inlineStyles(html: string, paragraph: string): string {
  return html
    .replace(/<p>/g, `<p style="${paragraph}">`)
    .replace(/<a /g, `<a style="${A}" `)
    .replace(/<img /g, `<img style="${IMG}" `)
    .replace(/<h1>/g, `<h2 style="${H2}">`)
    .replace(/<\/h1>/g, '</h2>')
    .replace(/<h2>/g, `<h2 style="${H2}">`)
    .replace(/<h3>/g, `<h3 style="${H3}">`)
    .replace(/<(ul|ol)>/g, `<$1 style="${LIST}">`)
    .replace(/<blockquote>/g, `<blockquote style="${QUOTE}">`)
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** The plain-text alternative: markdown with links expanded and marks removed. */
export function plainText(md: string): string {
  return md
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\\$/gm, '')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,;:!?])/g, '$1$2')
    .replace(/^\s*[-*]\s+/gm, '- ')
    .trim()
}

export function wrapLetter(bodyHtml: string, footerHtml: string, opts: { preheader?: string; wordmark?: string } = {}): string {
  const body = inlineStyles(bodyHtml, P)
  const foot = footerHtml ? `<hr style="${HR}">` + inlineStyles(footerHtml, P_FOOT) : ''
  const pre = opts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#ffffff;">${escapeHtml(opts.preheader)}</div>`
    : ''
  const mark = escapeHtml((opts.wordmark ?? site.name()).toUpperCase())
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title></title>
<style>
body{margin:0;padding:0;}
p{${P}}
a{${A}}
img{${IMG}}
h2{${H2}}
h3{${H3}}
hr{${HR}}
hr ~ p{${P_FOOT}}
</style>
</head>
<body style="margin:0;padding:0;">
${pre}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;"><tr>
<td style="padding:28px 24px;font-family:${FONT};font-size:18px;line-height:1.6;color:${TEXT};">
<p style="margin:0 0 28px;font-family:${UI};font-size:11px;letter-spacing:0.22em;font-weight:600;color:${site.accent};">${mark}</p>
${body}${foot}
</td></tr></table>
</td></tr></table>
</body></html>`
}
