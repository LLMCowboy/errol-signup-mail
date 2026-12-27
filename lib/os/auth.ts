// Server-side owner checks for the OS pages and server actions. Middleware is
// the first gate; these are the second, because a layout does not re-run on
// client-side navigation between sibling routes.
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { env } from '@/lib/env'
import { SESSION_COOKIE, verifySession } from '@/lib/os/session'
import { timingSafeEq } from '@/lib/util'

export async function isOwner(): Promise<boolean> {
  const c = await cookies()
  return verifySession(c.get(SESSION_COOKIE)?.value)
}

export async function requireOwner(): Promise<void> {
  if (!(await isOwner())) redirect('/login')
}

/** One owner, one password, from the environment. Pick a long one. */
export function checkPassword(pw: string): boolean {
  const want = env('OWNER_PASSWORD')
  if (!want || !pw) return false
  return timingSafeEq(pw, want)
}

export function ownerConfigured(): boolean {
  return !!env('OWNER_PASSWORD') && (!!env('SESSION_SECRET') || !!env('ADMIN_SECRET'))
}
