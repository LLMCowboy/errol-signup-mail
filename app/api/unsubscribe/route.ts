// Step two of the unsubscribe flow, and the RFC 8058 one-click target. The
// token is verified again here rather than trusted from the form round trip.
import { NextResponse, type NextRequest } from 'next/server'
import { verifyUnsubToken } from '@/lib/email/unsubscribe'
import { suppress } from '@/lib/suppression'
import { looksLikeEmail } from '@/lib/util'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function fields(req: NextRequest) {
  const ct = req.headers.get('content-type') ?? ''
  if (ct.includes('application/json')) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>
    return { email: typeof b.e === 'string' ? b.e : typeof b.email === 'string' ? b.email : '', token: typeof b.t === 'string' ? b.t : '' }
  }
  if (ct.includes('form')) {
    const form = await req.formData().catch(() => null)
    const e = String(form?.get('e') ?? '')
    const t = String(form?.get('t') ?? '')
    // One-click posts a form body of List-Unsubscribe=One-Click with the
    // address and token still in the URL.
    if (e && t) return { email: e, token: t }
  }
  return { email: req.nextUrl.searchParams.get('e') ?? '', token: req.nextUrl.searchParams.get('t') ?? '' }
}

export async function POST(req: NextRequest) {
  const { email, token } = await fields(req)
  const wantsHtml = (req.headers.get('accept') ?? '').includes('text/html')

  const done = (state: 'done' | 'error' | 'failed', status = 200) => {
    if (!wantsHtml) {
      return NextResponse.json(state === 'done' ? { ok: true, unsubscribed: true } : { ok: false, error: state }, { status: state === 'done' ? 200 : status })
    }
    const url = new URL('/unsubscribe', req.url)
    url.searchParams.set(state === 'done' ? 'done' : 'error', state === 'failed' ? '2' : '1')
    return NextResponse.redirect(url, 303)
  }

  if (!looksLikeEmail(email) || !verifyUnsubToken(email.trim(), token)) return done('error', 400)

  try {
    await suppress({ email: email.trim(), reason: 'unsubscribed via email link', source: 'unsubscribe_link' })
    return done('done')
  } catch (err) {
    console.error('[unsubscribe]', err instanceof Error ? err.message : err)
    return done('failed', 500)
  }
}
