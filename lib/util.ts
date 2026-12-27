import crypto from 'node:crypto'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function looksLikeEmail(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 320 && EMAIL_RE.test(v.trim())
}

export function normalizeEmail(v: string): string {
  return v.trim().toLowerCase()
}

/** Constant-time string compare that never throws. */
export function timingSafeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return crypto.timingSafeEqual(ba, bb)
}

/** A string field from untrusted JSON: trimmed, capped, never undefined. */
export function str(v: unknown, max = 500): string {
  if (typeof v === 'number') return String(v)
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/** Lowercase slug characters only. Safe inside a key, a tag or a URL. */
export function slug(v: unknown, fallback = '', max = 60): string {
  const s = str(v, max)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return s || fallback
}

/** "jane doe" -> "Jane". Empty when there is no usable name. */
export function firstName(name: string | null | undefined): string {
  const n = (name ?? '').trim()
  if (!n) return ''
  const first = n.split(/\s+/)[0]
  return first.charAt(0).toUpperCase() + first.slice(1)
}

export function sha256(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex')
}

/** A short, stable, non-reversible handle for an IP address. */
export function ipHash(ip: string | null | undefined): string | null {
  if (!ip) return null
  return sha256(`ip:${ip}`).slice(0, 24)
}

export function clientIp(headers: Headers): string | null {
  const xf = headers.get('x-forwarded-for')
  if (xf) return xf.split(',')[0].trim() || null
  return headers.get('x-real-ip')
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function longDate(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
