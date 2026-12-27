// Gate for the OS. Without the owner's session cookie, any /os address shows
// the sign-in card in place (a rewrite, so the URL stays /os/...), and
// /api/os/* answers 401. The public sign-up pages, the unsubscribe flow, the
// webhooks, the cron and the admin API (bearer token) are untouched.
import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifySession } from '@/lib/os/session'

export async function middleware(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value
  if (await verifySession(token)) return NextResponse.next()
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const url = req.nextUrl.clone()
  url.pathname = '/os-login'
  url.searchParams.set('next', req.nextUrl.pathname)
  return NextResponse.rewrite(url)
}

export const config = {
  matcher: ['/os', '/os/:path*', '/api/os/:path*'],
}
