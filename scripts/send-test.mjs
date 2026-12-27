#!/usr/bin/env node
// Send one template to one address, or just print how it renders.
//
//   node scripts/send-test.mjs --template book-club-welcome --to you@example.com --offer book-club --name Errol
//   node scripts/send-test.mjs --template book-club-welcome --offer book-club --preview
//
// While the gate is closed, --to must be one of TEST_RECIPIENTS; anything else
// is held, and the output says so.
import { api, args, fail } from './_lib.mjs'

const a = args()
if (!a.template) fail('--template <name> is required (a file in content/emails/, without .md)')

if (a.preview || !a.to) {
  const r = await api('preview', { template: a.template, offer: a.offer, name: a.name, email: a.to })
  console.log(`\nSubject:   ${r.subject}`)
  if (r.preheader) console.log(`Preheader: ${r.preheader}`)
  console.log('\n' + r.text + '\n')
  if (r.unresolved.length) console.log(`✗ unresolved tokens: ${r.unresolved.map((t) => `{{${t}}}`).join(' ')}\n`)
  else console.log('✓ every token resolved\n')
  process.exit(r.unresolved.length ? 1 : 0)
}

const r = await api('send-test', { template: a.template, to: a.to, offer: a.offer, name: a.name })
console.log(`\n${r.status === 'sent' ? '✓' : '✗'} ${r.status}${r.reason ? `: ${r.reason}` : ''}`)
if (r.subject) console.log(`  subject: ${r.subject}`)
if (r.providerId) console.log(`  resend id: ${r.providerId}`)
if (r.unresolved?.length) console.log(`  ✗ unresolved tokens: ${r.unresolved.map((t) => `{{${t}}}`).join(' ')}`)
console.log('')
process.exit(r.status === 'sent' ? 0 : 1)
