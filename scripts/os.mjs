#!/usr/bin/env node
// The OS from the command line. Everything the screens do, for Claude.
//
//   node scripts/os.mjs <resource> <verb> [--key value ...]
//
//   node scripts/os.mjs stats
//   node scripts/os.mjs contacts search --q jane --tag warm
//   node scripts/os.mjs contacts get --email jane@example.com
//   node scripts/os.mjs contacts create --email jane@example.com --name "Jane Doe" --tags dm,warm --about "asked about the club"
//   node scripts/os.mjs contacts note --id <uuid> --body "replied on IG, wants the Kybalion link"
//   node scripts/os.mjs contacts tag --id <uuid> --add warm --remove cold
//   node scripts/os.mjs metrics log --platform instagram --metric followers --value 104200 [--day 2026-12-27]
//   node scripts/os.mjs metrics latest
//   node scripts/os.mjs metrics pull
//   node scripts/os.mjs sequences list
//   node scripts/os.mjs sequences create --key welcome-3 --name "Welcome, three steps" --steps "book-club-welcome:0,book-club-reminder:3"
//   node scripts/os.mjs sequences steps --key welcome-3 --steps "a:0,b:2,c:5"
//   node scripts/os.mjs sequences enroll --key welcome-3 --tag never-received            (dry: shows the count)
//   node scripts/os.mjs sequences enroll --key welcome-3 --tag never-received --confirm  (does it)
//   node scripts/os.mjs sequences update --key welcome-3 --status active
//   node scripts/os.mjs templates list
//   node scripts/os.mjs templates get --key book-club-welcome
//   node scripts/os.mjs templates save --key book-club-welcome --file content/emails/book-club-welcome.md
//   node scripts/os.mjs templates seed
//   node scripts/os.mjs dispatch
//
// Values: --tags a,b and --emails a,b become lists; --steps "tpl:days,..." becomes
// a step list; --file reads a markdown file with front matter for templates.save;
// --confirm / --force are booleans. Everything else is passed as given.
import fs from 'node:fs'
import { api, args, fail } from './_lib.mjs'

const a = args()
const [resource, verb] = a._
if (!resource) fail('usage: node scripts/os.mjs <resource> <verb> [--key value ...]   (see the top of this file)')
const action = verb ? `${resource}.${verb}` : resource

const body = {}
for (const [k, v] of Object.entries(a)) {
  if (k === '_') continue
  if (['tags', 'emails', 'add', 'remove', 'contactIds'].includes(k)) body[k] = String(v).split(',').map((x) => x.trim()).filter(Boolean)
  else if (k === 'steps') body.steps = String(v).split(',').map((p) => {
    const [template, days] = p.split(':').map((x) => x.trim())
    return { template, delay_days: Number(days ?? 0) }
  })
  else if (k === 'file') {
    const raw = fs.readFileSync(String(v), 'utf8')
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
    if (m) {
      for (const line of m[1].split(/\r?\n/)) {
        const i = line.indexOf(':')
        if (i > 0) body[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '')
      }
      body.body_md = raw.slice(m[0].length).trim()
    } else body.body_md = raw.trim()
  } else if (v === true) body[k] = true
  else if (['limit', 'offset', 'days', 'delay_days'].includes(k)) body[k] = Number(v)
  else body[k] = v
}

const method = action === 'stats' ? 'GET' : 'POST'
const r = await api(action, body, method)

// A few shapes read better as tables.
if (action === 'contacts.search' && Array.isArray(r.items)) {
  console.log(`\n${r.total} match${r.total === 1 ? '' : 'es'}${r.items.length < r.total ? ` (showing ${r.items.length})` : ''}\n`)
  for (const c of r.items) console.log(`  ${c.email.padEnd(34)} ${(c.name ?? '').padEnd(24)} ${(c.offers ?? []).join(',').padEnd(18)} ${(c.tags ?? []).join(',')}${c.suppressed ? `  [${c.suppressed}]` : ''}  ${c.id}`)
  console.log('')
} else if (action === 'sequences.list' && Array.isArray(r.sequences)) {
  console.log('')
  for (const q of r.sequences) console.log(`  ${q.key.padEnd(26)} ${q.status.padEnd(8)} steps ${q.steps}  enrolled ${q.enrolled} (${q.active} active)  sent ${q.sent}  delivered ${q.delivered}  opened ${q.opened}  bounced ${q.bounced}  unsub ${q.unsubscribed}  waiting ${q.waiting}`)
  console.log('')
} else if (action === 'metrics.latest' && Array.isArray(r.latest)) {
  console.log('')
  for (const m of r.latest) console.log(`  ${m.label.padEnd(36)} ${m.value === null ? '–'.padStart(10) : String(m.value).padStart(10)}   ${m.delta7 === null ? '' : `7d ${m.delta7 >= 0 ? '+' : ''}${m.delta7}`}   ${m.delta30 === null ? '' : `30d ${m.delta30 >= 0 ? '+' : ''}${m.delta30}`}   ${m.day ?? ''}`)
  console.log('')
} else if (action === 'templates.list' && Array.isArray(r.templates)) {
  console.log('')
  for (const t of r.templates) console.log(`  ${t.key.padEnd(28)} ${t.source.padEnd(5)} ${t.subject}`)
  console.log('')
} else {
  console.log(JSON.stringify(r, null, 2))
}
