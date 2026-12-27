#!/usr/bin/env node
// Is everything in place? Reads /api/health on the deployed app and prints a
// checklist. Exit code 0 when ready, 1 when something is missing.
//
//   node scripts/check-setup.mjs
import { health } from './_lib.mjs'

const h = await health()
const ok = (b) => (b ? '✓' : '✗')
let problems = 0

console.log(`\nsignup-mail at ${h.site_url}\n`)
console.log('Settings')
for (const [k, present] of Object.entries(h.env)) {
  const required = h.missing !== undefined && !['RESEND_WEBHOOK_SECRET', 'MANYCHAT_SECRET', 'SITE_NAME', 'CONTACT_EMAIL', 'SESSION_SECRET', 'YOUTUBE_API_KEY', 'YOUTUBE_CHANNEL_ID', 'IG_USER_ID', 'IG_ACCESS_TOKEN'].includes(k)
  console.log(`  ${ok(present)} ${k}${!present && !required ? '   (optional)' : ''}`)
  if (!present && required) problems++
}

console.log('\nDatabase')
console.log(`  ${ok(String(h.db).startsWith('ok'))} ${h.db}`)
if (!String(h.db).startsWith('ok')) problems++

console.log('\nSending domain')
if (typeof h.domain === 'object' && h.domain) {
  const verified = String(h.domain.status).toLowerCase() === 'verified'
  console.log(`  ${ok(verified)} ${h.domain.name}: ${h.domain.status}`)
  if (!verified) problems++
} else {
  console.log(`  ? ${h.domain}`)
}
console.log(`  from: ${h.from ?? '(MAIL_FROM not set)'}`)

console.log('\nThe send gate')
console.log(`  ${h.live ? '●' : '○'} ${h.gate}`)

console.log('\nOffers')
for (const o of h.offers) console.log(`  /join/${o.slug}  welcome=${o.welcome}  follow-ups=${o.follow_ups}${o.starts_on ? `  starts ${o.starts_on}` : ''}`)
console.log('\nTemplates')
console.log(`  ${h.templates.join(', ')}`)
console.log(`\nThe OS: ${h.os}  (sign in with OWNER_PASSWORD)`)

console.log(problems ? `\n✗ ${problems} thing(s) to fix before going live.\n` : '\n✓ Ready.\n')
process.exit(problems ? 1 : 0)
