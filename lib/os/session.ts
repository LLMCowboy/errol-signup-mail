// The owner's session cookie: `<expiry>.<hmac>`, signed with SESSION_SECRET
// (or ADMIN_SECRET when that is not set). Web Crypto only, so the same code
// runs in middleware (edge) and in route handlers (node).
export const SESSION_COOKIE = 'os_session'
const DAYS = 30

function secret(): string | null {
  const s = (process.env.SESSION_SECRET ?? '').trim() || (process.env.ADMIN_SECRET ?? '').trim()
  return s || null
}

async function hmacHex(key: string, data: string): Promise<string> {
  const enc = new TextEncoder()
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(data))
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function ctEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function sessionMaxAgeSeconds(): number {
  return DAYS * 86_400
}

export async function makeSession(now = Date.now()): Promise<string | null> {
  const s = secret()
  if (!s) return null
  const exp = now + DAYS * 86_400_000
  return `${exp}.${await hmacHex(s, `os:${exp}`)}`
}

export async function verifySession(token: string | undefined | null, now = Date.now()): Promise<boolean> {
  const s = secret()
  if (!s || !token) return false
  const dot = token.indexOf('.')
  if (dot <= 0) return false
  const exp = Number(token.slice(0, dot))
  const sig = token.slice(dot + 1)
  if (!Number.isFinite(exp) || exp < now) return false
  const expected = await hmacHex(s, `os:${exp}`)
  return ctEqual(sig, expected)
}
