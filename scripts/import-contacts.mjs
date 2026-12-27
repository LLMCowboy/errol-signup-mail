#!/usr/bin/env node
// Load a CSV of people into the database WITHOUT sending anything.
//
//   node scripts/import-contacts.mjs data/book-club.csv --offer book-club --source gmass-export --tag never-received
//   node scripts/import-contacts.mjs data/recent.csv --offer book-club --source dm --tag recent --welcome
//
// The CSV needs a header row with an "email" column. A "name" column, or
// "first name"/"last name" columns, are used when present. Everyone lands as a
// sign-up for --offer with the given --tag, so a broadcast can target exactly
// them later. Repeat runs are safe: nobody is duplicated.
//
// With --welcome each row is treated as a real sign-up: the welcome email goes
// out at once (through the gate like everything else), one every half second.
// Use it for a handful of warm people, not for a list.
//
// Keep CSVs in data/ (gitignored). They are other people's personal data.
import fs from 'node:fs'
import { api, args, fail, mask, parseCsv, sleep } from './_lib.mjs'

const a = args()
const file = a._[0]
if (!file) fail('usage: node scripts/import-contacts.mjs <file.csv> --offer <slug> --source <where-it-came-from> [--tag <tag>]')
if (!a.offer) fail('--offer is required (book-club, mentorship, workshops)')
if (!fs.existsSync(file)) fail(`no such file: ${file}`)

const rows = parseCsv(fs.readFileSync(file, 'utf8'))
if (rows.length < 2) fail('the CSV has no data rows')
const header = rows[0].map((h) => h.trim().toLowerCase())
const col = (names) => header.findIndex((h) => names.some((n) => h === n || h.includes(n)))
const iEmail = col(['email', 'e-mail'])
if (iEmail === -1) fail(`no email column found. Header was: ${header.join(', ')}`)
const iName = col(['full name', 'name'])
const iFirst = col(['first'])
const iLast = col(['last', 'surname'])

const people = []
for (const r of rows.slice(1)) {
  const email = (r[iEmail] ?? '').trim()
  if (!email) continue
  let name = iName !== -1 && !header[iName].includes('first') && !header[iName].includes('last') ? (r[iName] ?? '').trim() : ''
  if (!name && (iFirst !== -1 || iLast !== -1)) name = [r[iFirst] ?? '', r[iLast] ?? ''].map((s) => s.trim()).filter(Boolean).join(' ')
  people.push({ email, name })
}
console.log(`\n${people.length} rows with an email in ${file}`)

if (a.welcome) {
  if (people.length > 50) fail(`--welcome is for a handful of people (${people.length} here). Import without --welcome and use broadcast.mjs for a list.`)
  const tally = {}
  for (const p of people) {
    const r = await api('signup', { offer: a.offer, email: p.email, name: p.name, tags: a.tag ? [a.tag] : [] })
    const st = r.ok ? r.welcome?.status ?? 'none' : `invalid (${r.error})`
    tally[st] = (tally[st] ?? 0) + 1
    console.log(`  ${st.padEnd(10)} ${mask(p.email)}${r.welcome?.reason ? `  ${r.welcome.reason}` : ''}`)
    await sleep(500)
  }
  console.log(`\n${JSON.stringify(tally)}`)
  if (tally.held) console.log('  "held" = the gate is closed (SEND_LIVE is not true). They go out with: npm run stats -- --release, once it is open.')
  console.log('')
  process.exit(0)
}

const totals = { total: 0, new_contacts: 0, existing_contacts: 0, new_signups: 0, invalid: 0, blocked: 0, invalid_rows: [] }
for (let i = 0; i < people.length; i += 200) {
  const batch = people.slice(i, i + 200)
  const r = await api('import', { offer: a.offer, source: a.source ?? 'import', tags: a.tag ? [a.tag] : [], rows: batch })
  for (const k of Object.keys(totals)) {
    if (k === 'invalid_rows') totals.invalid_rows.push(...(r.invalid_rows ?? []))
    else totals[k] += r[k] ?? 0
  }
  process.stdout.write(`  ${Math.min(i + 200, people.length)}/${people.length}\r`)
}
console.log(`\n  new contacts:       ${totals.new_contacts}`)
console.log(`  already known:      ${totals.existing_contacts}`)
console.log(`  new sign-ups:       ${totals.new_signups}  (offer ${a.offer}${a.tag ? `, tag ${a.tag}` : ''})`)
console.log(`  invalid addresses:  ${totals.invalid}${totals.invalid_rows.length ? `  e.g. ${totals.invalid_rows.slice(0, 5).join(', ')}` : ''}`)
if (totals.blocked) console.log(`  blocked (bounced or complained before): ${totals.blocked}`)
console.log('\nNothing was sent. Next: a dry broadcast, e.g.')
console.log(`  node scripts/broadcast.mjs --template reengage-book-club --campaign <name> --offer ${a.offer}${a.tag ? ` --tag ${a.tag}` : ''}\n`)
