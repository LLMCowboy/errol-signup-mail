// One definition of the unsubscribe token, used by the link generator and by
// the endpoint that honours it. Two copies of an HMAC is how you ship a live
// unsubscribe link nobody can use.
import crypto from 'node:crypto'
import { site } from '@/config/site'
import { env } from '@/lib/env'
import { timingSafeEq } from '@/lib/util'

// 32 hex chars = 128 bits: hopeless to guess, short enough to survive mail
// clients that wrap long URLs. Changing UNSUB_SECRET invalidates every link
// already sitting in an inbox.
export function unsubToken(email: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex').slice(0, 32)
}

function link(base: string, email: string): string {
  const secret = env('UNSUB_SECRET')
  if (!secret) return base
  return `${base}?e=${encodeURIComponent(email.trim().toLowerCase())}&t=${unsubToken(email, secret)}`
}

/** The link in the email body: opens a confirm page (two steps, so link scanners cannot unsubscribe people). */
export function unsubLink(email: string): string {
  return link(`${site.url()}/unsubscribe`, email)
}

/** RFC 8058 one-click target for the List-Unsubscribe header: the mail client POSTs here. */
export function oneClickLink(email: string): string {
  return link(`${site.url()}/api/unsubscribe`, email)
}

/** Constant-time check. False for every failure mode, so callers show one indistinguishable error. */
export function verifyUnsubToken(email: string, token: string | null | undefined): boolean {
  const secret = env('UNSUB_SECRET')
  if (!secret || !token || !email) return false
  return timingSafeEq(token, unsubToken(email, secret))
}
