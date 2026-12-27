// The form's target. Accepts an HTML form post (redirects back to a page) or
// JSON (answers JSON). Either way the work is handleSignup.
import { NextResponse, type NextRequest } from 'next/server'
import { getOffer } from '@/config/offers'
import { handleSignup } from '@/lib/signup'
import { clientIp, ipHash, slug, str } from '@/lib/util'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

type Body = { offer: string; email: string; name: string; note: string; website: string }

async function readBody(req: NextRequest): Promise<{ body: Body; isForm: boolean }> {
  const ct = req.headers.get('content-type') ?? ''
  if (ct.includes('application/json')) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>
    return { isForm: false, body: { offer: slug(j.offer), email: str(j.email, 320), name: str(j.name, 120), note: str(j.note, 4000), website: str(j.website, 100) } }
  }
  const f = await req.formData().catch(() => null)
  const g = (k: string) => (f ? String(f.get(k) ?? '') : '')
  return { isForm: true, body: { offer: slug(g('offer')), email: str(g('email'), 320), name: str(g('name'), 120), note: str(g('note'), 4000), website: str(g('website'), 100) } }
}

export async function POST(req: NextRequest) {
  const { body, isForm } = await readBody(req)
  const offer = getOffer(body.offer)

  const back = (code: string) => {
    const url = new URL(`/join/${offer?.slug ?? ''}`, req.url)
    url.searchParams.set('error', code)
    if (body.email) url.searchParams.set('email', body.email)
    if (body.name) url.searchParams.set('name', body.name)
    return NextResponse.redirect(url, 303)
  }

  if (!offer) return isForm ? NextResponse.redirect(new URL('/', req.url), 303) : NextResponse.json({ error: 'unknown offer' }, { status: 400 })

  // Honeypot filled: a bot. Pretend it worked and do nothing.
  if (body.website) {
    return isForm ? NextResponse.redirect(new URL(`/thanks/${offer.slug}?s=sent`, req.url), 303) : NextResponse.json({ ok: true })
  }

  try {
    const r = await handleSignup({
      offer: offer.slug,
      email: body.email,
      name: body.name,
      note: body.note,
      source: 'form',
      ipHash: ipHash(clientIp(req.headers)),
      consentText: `form:${offer.slug}`,
    })
    if (!r.ok) {
      if (isForm) return back(r.rateLimited ? 'rate' : 'email')
      return NextResponse.json({ ok: false, error: r.error }, { status: r.rateLimited ? 429 : 400 })
    }
    const status = r.welcome?.status ?? 'none'
    if (isForm) return NextResponse.redirect(new URL(`/thanks/${offer.slug}?s=${encodeURIComponent(status)}`, req.url), 303)
    return NextResponse.json({ ok: true, signup_id: r.signupId, welcome: r.welcome, follow_ups: r.followUps })
  } catch (err) {
    console.error('[subscribe]', err instanceof Error ? err.message : err)
    return isForm ? back('server') : NextResponse.json({ ok: false, error: 'server error' }, { status: 500 })
  }
}
