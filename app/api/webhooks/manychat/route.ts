// Sign-ups from a ManyChat flow (Instagram DMs). Needs ManyChat Pro for the
// External Request action. See CLAUDE.md, "ManyChat".
//
//   POST https://<SITE_URL>/api/webhooks/manychat
//   header  x-webhook-secret: <MANYCHAT_SECRET>
//   body    { "offer": "book-club", "email": "...", "first_name": "...",
//             "last_name": "...", "ig_username": "...", "subscriber_id": "..." }
//
// The response carries the welcome's status, so the flow can say "sent, check
// your inbox" or "that address did not look right" back in the DM.
import { NextResponse, type NextRequest } from 'next/server'
import { getOffer } from '@/config/offers'
import { env } from '@/lib/env'
import { handleSignup } from '@/lib/signup'
import { slug, str, timingSafeEq } from '@/lib/util'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function POST(req: NextRequest) {
  const secret = env('MANYCHAT_SECRET')
  if (!secret) return NextResponse.json({ error: 'receiver not configured (MANYCHAT_SECRET)' }, { status: 503 })
  const offered = req.headers.get('x-webhook-secret') ?? ''
  if (!offered || !timingSafeEq(offered, secret)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const p = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const offer = getOffer(slug(p.offer))
  if (!offer) return NextResponse.json({ ok: false, error: 'unknown offer' }, { status: 400 })

  const name = str(p.name, 120) || [str(p.first_name, 60), str(p.last_name, 60)].filter(Boolean).join(' ')
  try {
    const r = await handleSignup({
      offer: offer.slug,
      email: str(p.email, 320),
      name,
      source: 'manychat',
      igUsername: str(p.ig_username, 120).replace(/^@/, '') || null,
      consentText: str(p.consent_text, 2000) || `manychat:${offer.slug}`,
      tags: ['manychat'],
    })
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 })
    return NextResponse.json({ ok: true, welcome: r.welcome?.status ?? 'none', signup_id: r.signupId })
  } catch (err) {
    console.error('[webhooks/manychat]', err instanceof Error ? err.message : err)
    return NextResponse.json({ ok: false, error: 'server error' }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, receiver: 'manychat', configured: !!env('MANYCHAT_SECRET') })
}
