// Public, value-free: says which settings exist, whether the database answers,
// and whether the sending domain is verified. Nothing here is a secret, and
// nothing here sends.
import { NextResponse } from 'next/server'
import { offerList } from '@/config/offers'
import { site } from '@/config/site'
import { db } from '@/lib/db'
import { resendDomains } from '@/lib/email/resend'
import { listTemplates } from '@/lib/email/template'
import { env, isLive, testRecipients } from '@/lib/env'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const REQUIRED = ['RESEND_API_KEY', 'MAIL_FROM', 'MAIL_REPLY_TO', 'POSTAL_ADDRESS', 'SITE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'UNSUB_SECRET', 'CRON_SECRET', 'ADMIN_SECRET', 'OWNER_PASSWORD']
const OPTIONAL = ['RESEND_WEBHOOK_SECRET', 'MANYCHAT_SECRET', 'SITE_NAME', 'CONTACT_EMAIL', 'SESSION_SECRET', 'YOUTUBE_API_KEY', 'YOUTUBE_CHANNEL_ID', 'IG_USER_ID', 'IG_ACCESS_TOKEN']

export async function GET() {
  const envState: Record<string, boolean> = {}
  for (const k of [...REQUIRED, ...OPTIONAL]) envState[k] = !!env(k)
  const missing = REQUIRED.filter((k) => !env(k))

  let dbState = 'not configured'
  if (env('SUPABASE_URL') && env('SUPABASE_SERVICE_ROLE_KEY')) {
    const r = await db().from('contacts').select('id', { count: 'exact', head: true })
    dbState = r.error ? `error: ${r.error.message}` : `ok (${r.count ?? 0} contacts)`
  }

  let domain: unknown = 'unknown'
  const from = site.from() ?? ''
  const host = from.match(/@([^>\s]+)/)?.[1]?.toLowerCase() ?? null
  if (host && env('RESEND_API_KEY')) {
    const list = await resendDomains().catch(() => null)
    if (list === null) domain = 'not readable with this API key (needs full access); check the Resend dashboard'
    else {
      const d = list.find((x) => x.name.toLowerCase() === host)
      domain = d ? { name: d.name, status: d.status } : { name: host, status: 'NOT IN THIS RESEND ACCOUNT' }
    }
  }

  const live = isLive()
  return NextResponse.json({
    ok: missing.length === 0 && dbState.startsWith('ok'),
    live,
    gate: live ? 'OPEN: mail goes to everyone' : `CLOSED: mail goes only to ${[...testRecipients()].join(', ') || '(no TEST_RECIPIENTS set)'}; everything else is held`,
    missing,
    env: envState,
    db: dbState,
    from: from ? from.replace(/<[^>]+>/, '<...>') : null,
    domain,
    site_url: site.url(),
    offers: offerList().map((o) => ({ slug: o.slug, path: `/join/${o.slug}`, welcome: o.welcome, follow_ups: o.followUps.length, starts_on: o.startsOn ?? null })),
    templates: (await listTemplates().catch(() => [])).map((t) => `${t.key} (${t.source})`),
    os: `${site.url()}/os`,
  })
}
