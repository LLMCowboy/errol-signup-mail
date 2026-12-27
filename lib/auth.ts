// Bearer-token checks for the admin API and the cron route. Both fail closed:
// no secret configured means nobody gets in, not everybody.
import { env } from '@/lib/env'
import { timingSafeEq } from '@/lib/util'

function bearer(req: Request): string {
  const h = req.headers.get('authorization') ?? ''
  return h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : ''
}

export function isAdmin(req: Request): boolean {
  const secret = env('ADMIN_SECRET')
  if (!secret) return false
  const offered = bearer(req)
  return !!offered && timingSafeEq(offered, secret)
}

/** Vercel cron sends `Authorization: Bearer $CRON_SECRET`. The admin secret also works, so a person can trigger a run by hand. */
export function isCron(req: Request): boolean {
  const offered = bearer(req)
  if (!offered) return false
  const cron = env('CRON_SECRET')
  if (cron && timingSafeEq(offered, cron)) return true
  return isAdmin(req)
}

export function unauthorized() {
  return Response.json({ error: 'unauthorized' }, { status: 401 })
}
