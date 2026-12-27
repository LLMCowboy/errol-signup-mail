// Resend delivery events. RECEIVE ONLY: records what happened to mail already
// sent, and retires an address on a bounce or a complaint.
//
// Setup: Resend -> Webhooks -> Add endpoint https://<SITE_URL>/api/webhooks/resend
// with the email.* events, then put the signing secret in RESEND_WEBHOOK_SECRET.
// Until that secret is set, every POST is refused: an unsigned bounce event
// would let anyone retire any address.
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { suppress } from '@/lib/suppression'
import { env } from '@/lib/env'
import { looksLikeEmail, sha256 } from '@/lib/util'
import { verifySvix, webhookHeaders } from '@/lib/webhooks/verify'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

type ResendEvent = {
  type?: string
  created_at?: string
  data?: {
    email_id?: string
    to?: string[] | string
    subject?: string
    created_at?: string
    bounce?: { type?: string; subType?: string; message?: string }
    [k: string]: unknown
  }
}

const STATUS_FOR: Record<string, string | null> = {
  'email.sent': 'sent',
  'email.scheduled': 'scheduled',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
  'email.opened': null,
  'email.clicked': null,
}

const RANK: Record<string, number> = { scheduled: 0, sent: 1, delayed: 2, delivered: 3, failed: 9, bounced: 9, complained: 9 }

function recipients(data: ResendEvent['data']): string[] {
  const to = data?.to
  const list = Array.isArray(to) ? to : typeof to === 'string' ? [to] : []
  return list.map((e) => String(e).trim().toLowerCase()).filter(looksLikeEmail)
}

export async function POST(req: Request) {
  const raw = await req.text()
  const check = verifySvix({ secret: env('RESEND_WEBHOOK_SECRET'), rawBody: raw, headers: req.headers })
  if (!check.ok) return NextResponse.json({ error: 'invalid signature' }, { status: 401 })
  if (!check.verified) return NextResponse.json({ error: 'RESEND_WEBHOOK_SECRET is not set; refusing unverified events' }, { status: 503 })

  let event: ResendEvent
  try {
    event = JSON.parse(raw) as ResendEvent
  } catch {
    return NextResponse.json({ error: 'malformed json' }, { status: 400 })
  }

  const type = typeof event.type === 'string' ? event.type : 'unknown'
  const messageId = event.data?.email_id ?? null
  const eventId = webhookHeaders(req.headers).id ?? `${type}:${messageId ?? 'none'}:${sha256(raw).slice(0, 24)}`
  const occurredAt = event.created_at ?? event.data?.created_at ?? new Date().toISOString()
  const emails = recipients(event.data)

  // Durable capture first, idempotent on the provider's event id.
  const ins = await db()
    .from('events')
    .upsert(
      { provider: 'resend', event_type: type, provider_event_id: eventId, provider_message_id: messageId, email: emails[0] ?? null, payload: event, occurred_at: occurredAt },
      { onConflict: 'provider,provider_event_id', ignoreDuplicates: true },
    )
    .select('id')
  if (ins.error) return NextResponse.json({ ok: false, error: 'capture failed' }, { status: 500 })
  if (!ins.data || ins.data.length === 0) return NextResponse.json({ ok: true, duplicate: true })

  const result: Record<string, unknown> = { event: type }

  // Project onto the ledger row, monotonically.
  const next = STATUS_FOR[type] ?? null
  if (messageId && next) {
    const cur = await db().from('sends').select('id,delivery_status,status').eq('provider_id', messageId).maybeSingle()
    const row = cur.data as { id: string; delivery_status: string | null; status: string } | null
    if (row) {
      const prev = row.delivery_status ?? ''
      if ((RANK[next] ?? 0) >= (RANK[prev] ?? -1)) {
        const patch: Record<string, unknown> = { delivery_status: next }
        // A scheduled email that Resend has now sent moves to 'sent' in our ledger too.
        if (row.status === 'scheduled' && (next === 'sent' || next === 'delivered')) {
          patch.status = 'sent'
          patch.sent_at = occurredAt
        }
        if (next === 'bounced' || next === 'failed') patch.error = event.data?.bounce?.message?.slice(0, 500) ?? `${type}`
        await db().from('sends').update(patch).eq('id', row.id)
      }
      result.delivery_status = next
    }
  }

  // Engagement: first open and first click, kept on the ledger row.
  if (messageId && (type === 'email.opened' || type === 'email.clicked')) {
    const col = type === 'email.opened' ? 'opened_at' : 'clicked_at'
    await db().from('sends').update({ [col]: occurredAt }).eq('provider_id', messageId).is(col, null)
    result.engagement = col
  }

  // Compliance: retire the address on a bounce or a complaint. Every bounce
  // class suppresses, transient included; a person can be restored by deleting
  // the row, sender reputation cannot.
  if (type === 'email.bounced' || type === 'email.complained') {
    const isComplaint = type === 'email.complained'
    const b = event.data?.bounce
    const reason = isComplaint ? 'spam complaint reported via Resend' : `bounce ${b?.type ?? 'unknown'}/${b?.subType ?? 'unknown'}: ${b?.message ?? 'no detail'}`
    const done: string[] = []
    for (const email of emails) {
      await suppress({ email, reason, source: isComplaint ? 'resend_complaint' : 'resend_bounce' })
      done.push(email)
    }
    result.suppressed = done
  }

  return NextResponse.json({ ok: true, ...result })
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    receiver: 'resend',
    signature_verification: env('RESEND_WEBHOOK_SECRET') ? 'enforced' : 'unconfigured: POSTs are refused with 503 until RESEND_WEBHOOK_SECRET is set',
    accepts: Object.keys(STATUS_FOR),
  })
}
