// Owner sign-in: one password from the environment, one signed cookie.
import { NextResponse, type NextRequest } from 'next/server'
import { checkPassword } from '@/lib/os/auth'
import { SESSION_COOKIE, makeSession, sessionMaxAgeSeconds } from '@/lib/os/session'
import { sleep } from '@/lib/util'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  const password = String(form?.get('password') ?? '')
  const nextRaw = String(form?.get('next') ?? '/os')
  const next = nextRaw.startsWith('/os') ? nextRaw : '/os'

  if (!checkPassword(password)) {
    // A small, constant delay blunts guessing without needing state.
    await sleep(800)
    return NextResponse.redirect(new URL(`/login?error=1&next=${encodeURIComponent(next)}`, req.url), 303)
  }
  const token = await makeSession()
  if (!token) return NextResponse.redirect(new URL('/login?error=2', req.url), 303)

  const res = NextResponse.redirect(new URL(next, req.url), 303)
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: req.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: sessionMaxAgeSeconds(),
  })
  return res
}
