#!/usr/bin/env node
// Send one template to a segment: everyone signed up for --offer (and tagged
// --tag, if given), minus unsubscribes and bounces, minus anyone already in
// this --campaign. Dry by default. Add --live to send.
//
//   node scripts/broadcast.mjs --template reengage-book-club --campaign reengage-2027-01 --offer book-club --tag never-received
//   node scripts/broadcast.mjs --template reengage-book-club --campaign reengage-2027-01 --offer book-club --tag never-received --live --max 100
//
// --campaign is the ledger key. Run the same command tomorrow with --max 150
// and it continues where it left off; nobody gets it twice.
// --max caps this run (default 100: the Resend free plan's daily limit, and a
// sane first day for a new sending domain).
import { api, args, fail, sleep } from './_lib.mjs'

const a = args()
for (const k of ['template', 'campaign', 'offer']) if (!a[k]) fail(`--${k} is required`)
const max = Math.max(1, Number(a.max) || 100)

const dry = await api('broadcast', { template: a.template, campaign: a.campaign, offer: a.offer, tag: a.tag, dry: true })
console.log(`\ncampaign ${dry.campaign}: template ${dry.template}, offer ${dry.offer}${dry.tag ? `, tag ${dry.tag}` : ''}`)
console.log(`  already in this campaign: ${dry.already_in_campaign}`)
console.log(`  remaining to send:        ${dry.remaining}${dry.sample.length ? `   e.g. ${dry.sample.join(', ')}` : ''}`)

if (!a.live) {
  console.log('\nDry run. Nothing sent. Add --live to send (up to --max per run, default 100).\n')
  process.exit(0)
}
if (!dry.remaining) {
  console.log('\nNothing left to send.\n')
  process.exit(0)
}

console.log(`\nSending up to ${Math.min(max, dry.remaining)} now. Ctrl-C within 5 seconds to stop.`)
await sleep(5000)

const tally = {}
let processed = 0
let remaining = dry.remaining
while (processed < max && remaining > 0) {
  const limit = Math.min(50, max - processed)
  const r = await api('broadcast', { template: a.template, campaign: a.campaign, offer: a.offer, tag: a.tag, dry: false, limit })
  for (const [k, v] of Object.entries(r.tally)) tally[k] = (tally[k] ?? 0) + v
  for (const d of r.detail ?? []) console.log(`  ${d}`)
  processed += r.processed
  remaining = r.remaining
  process.stdout.write(`  ${processed} processed, ${remaining} remaining\n`)
  if (!r.processed) break
  await sleep(1500)
}
console.log(`\nDone for this run: ${JSON.stringify(tally)}${remaining ? `. ${remaining} remain for the next run.` : '. Campaign complete.'}`)
if (tally.held) console.log('  "held" means the gate is closed (SEND_LIVE is not true). Open it, then: node scripts/broadcast.mjs ... --live, or release held sends with the dispatcher.')
console.log('')
