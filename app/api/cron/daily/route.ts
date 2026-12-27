// Once a day (vercel.json, 14:00 UTC): log the list size and pull any metric
// connectors, then run the dispatcher: hand far-out follow-ups to Resend as
// they come within 30 days, send sequence steps that are due, retry failures,
// release anything held once the gate is open. Vercel calls it with
// Authorization: Bearer $CRON_SECRET; the admin secret also works by hand.
import { NextResponse, type NextRequest } from 'next/server'
import { isCron, unauthorized } from '@/lib/auth'
import { dispatch } from '@/lib/dispatch'
import { pullConnectors } from '@/lib/os/metrics'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function handle(req: NextRequest) {
  if (!isCron(req)) return unauthorized()
  const started = Date.now()
  const metrics = await pullConnectors().catch((err) => ({ error: err instanceof Error ? err.message : String(err) }))
  try {
    const r = await dispatch({ limit: 200 })
    return NextResponse.json({ ok: true, ms: Date.now() - started, metrics, ...r })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron/daily]', message)
    return NextResponse.json({ ok: false, error: message, metrics }, { status: 500 })
  }
}

export const GET = handle
export const POST = handle
