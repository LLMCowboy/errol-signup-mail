#!/usr/bin/env node
// What has happened so far.
//
//   node scripts/stats.mjs
//   node scripts/stats.mjs --release      also run the dispatcher (held, queued, failed rows)
import { api, args } from './_lib.mjs'

const a = args()
const s = await api('stats', null, 'GET')

console.log(`\ncontacts: ${s.contacts}   suppressed: ${s.suppressions}   waiting (held or queued): ${s.waiting_held_or_queued}   sent or scheduled in the last 24h: ${s.sent_or_scheduled_last_24h}`)
console.log('\nsign-ups per offer')
for (const [k, v] of Object.entries(s.signups_per_offer)) console.log(`  ${k.padEnd(14)} ${v}`)
console.log('\nsends by offer / kind / status')
for (const r of s.sends_by_offer_kind_status) console.log(`  ${String(r.offer).padEnd(14)} ${String(r.kind).padEnd(10)} ${String(r.status).padEnd(10)} ${r.n}`)
if (Object.keys(s.delivery_status_counts).length) {
  console.log('\ndelivery (from Resend webhooks)')
  for (const [k, v] of Object.entries(s.delivery_status_counts)) console.log(`  ${k.padEnd(14)} ${v}`)
}
if (s.recent_failures.length) {
  console.log('\nrecent failures and refusals')
  for (const f of s.recent_failures) console.log(`  ${f.created_at.slice(0, 16)}  ${f.status.padEnd(8)} ${f.template.padEnd(22)} ${f.email}  ${f.error ?? ''}`)
}

if (a.release) {
  const r = await api('release', { limit: 200 })
  console.log(`\ndispatcher: scanned ${r.scanned}, sent ${r.sent}, scheduled ${r.scheduled}, still held ${r.held}, still queued ${r.queued}, failed ${r.failed}, refused ${r.refused}, cancelled ${r.cancelled}`)
  for (const d of r.detail.slice(0, 30)) console.log(`  ${d}`)
}
console.log('')
