// Once a day (vercel.json): hand far-out follow-ups to Resend as they come
// within 30 days, retry failures, release anything held once the gate is
// open. Vercel calls it with Authorization: Bearer $CRON_SECRET.
import { NextResponse, type NextRequest } from 'next/server'
import { isCron, unauthorized } from '@/lib/auth'
import { dispatch } from '@/lib/dispatch'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function handle(req: NextRequest) {
  if (!isCron(req)) return unauthorized()
  const started = Date.now()
  try {
    const r = await dispatch({ limit: 200 })
    return NextResponse.json({ ok: true, ms: Date.now() - started, ...r })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron/daily]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

export const GET = handle
export const POST = handle
