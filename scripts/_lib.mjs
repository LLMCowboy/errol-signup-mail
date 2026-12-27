// Shared bits for the scripts. The scripts are thin: they call the deployed
// app's admin API, so the only local settings they need are APP_URL and
// ADMIN_SECRET (in .env.local). The database key never leaves Vercel.
import fs from 'node:fs'
import path from 'node:path'

export function loadEnv() {
  for (const f of ['.env.local', '.env']) {
    const p = path.join(process.cwd(), f)
    if (!fs.existsSync(p)) continue
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
      if (!m) continue
      let v = m[2].trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
      else v = v.replace(/\s+#.*$/, '')
      if (!(m[1] in process.env)) process.env[m[1]] = v
    }
  }
}

/** --key value and --flag, plus bare positionals in _ */
export function args(argv = process.argv.slice(2)) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      const n = argv[i + 1]
      if (n !== undefined && !n.startsWith('--')) {
        out[k] = n
        i++
      } else out[k] = true
    } else out._.push(a)
  }
  return out
}

export function fail(msg) {
  console.error(`\n✗ ${msg}\n`)
  process.exit(1)
}

function base() {
  loadEnv()
  const b = (process.env.APP_URL || '').replace(/\/+$/, '')
  if (!b) fail('APP_URL is not set. Put APP_URL=https://your-app.vercel.app (or http://localhost:3000) in .env.local')
  return b
}

export async function api(action, body, method = 'POST') {
  const b = base()
  const secret = process.env.ADMIN_SECRET
  if (!secret) fail('ADMIN_SECRET is not set in .env.local (it must match the value on Vercel)')
  let res
  try {
    res = await fetch(`${b}/api/admin/${action}`, {
      method,
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    })
  } catch (err) {
    fail(`could not reach ${b}: ${err.message}`)
  }
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    fail(`${action}: HTTP ${res.status} ${text.slice(0, 300)}`)
  }
  if (!res.ok) fail(`${action}: HTTP ${res.status} ${json.error ?? text.slice(0, 300)}`)
  return json
}

export async function health() {
  const b = base()
  let res
  try {
    res = await fetch(`${b}/api/health`)
  } catch (err) {
    fail(`could not reach ${b}/api/health: ${err.message}`)
  }
  const json = await res.json().catch(() => null)
  if (!json) fail(`health: HTTP ${res.status} with a non-JSON body. Is the app deployed at APP_URL?`)
  return json
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Minimal RFC 4180: quoted fields, doubled quotes, newlines inside quotes. Returns rows of strings. */
export function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.some((x) => x.trim() !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((x) => x.trim() !== '')) rows.push(row)
  return rows
}

export function mask(email) {
  return String(email).replace(/^(.{2}).*(@.*)$/, '$1***$2')
}
