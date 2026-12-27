// Gate for the OS: everything under /os and /api/os needs the owner's session
// cookie. The public sign-up pages, the unsubscribe flow, the webhooks, the
// cron and the admin API (bearer token) are untouched.
import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifySession } from '@/lib/os/session'

export async function middleware(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value
  if (await verifySession(token)) return NextResponse.next()
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const url = new URL('/login', req.url)
  url.searchParams.set('next', req.nextUrl.pathname)
  return NextResponse.redirect(url)
}

export const config = {
  matcher: ['/os/:path*', '/api/os/:path*'],
}
