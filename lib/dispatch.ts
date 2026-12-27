// The dispatcher: moves ledger rows that are waiting. Run by the daily cron,
// by the Email page's "Run now" button and by /api/admin/release. It never
// invents a send; it only retries rows the sign-up, enrolment or broadcast
// paths already wrote, through the same sendTemplate.
//
//   queued  -> follow-ups more than 30 days out, handed to Resend once in range;
//              sequence steps, sent on the day they are due
//   held    -> written while the gate was closed; sent once SEND_LIVE=true
//   failed  -> retried up to three attempts
import { db, must, type SendRow } from '@/lib/db'
import { sendTemplate } from '@/lib/email/send'
import { activeSequenceIds, completeIfDone } from '@/lib/os/sequences'
import { sleep } from '@/lib/util'

export type DispatchResult = {
  scanned: number
  sent: number
  scheduled: number
  queued: number
  held: number
  failed: number
  refused: number
  cancelled: number
  duplicate: number
  paused: number
  completed: number
  detail: string[]
}

const SPACING_MS = 125
const MISSED_GRACE_MS = 2 * 86_400_000
const TIME_BUDGET_MS = 45_000

export async function dispatch({ limit = 50 } = {}): Promise<DispatchResult> {
  const out: DispatchResult = { scanned: 0, sent: 0, scheduled: 0, queued: 0, held: 0, failed: 0, refused: 0, cancelled: 0, duplicate: 0, paused: 0, completed: 0, detail: [] }
  const nowIso = new Date().toISOString()

  // Sequence rows wait for their day; everything else is eligible as soon as
  // it is queued (sendTemplate decides between now and a Resend schedule).
  const rows = must(
    await db()
      .from('sends')
      .select('*')
      .in('status', ['queued', 'held', 'failed'])
      .lt('attempts', 3)
      .or(`kind.neq.sequence,due_at.lte.${nowIso}`)
      .order('created_at', { ascending: true })
      .limit(limit),
    'sends read',
  ) as SendRow[]
  out.scanned = rows.length
  if (!rows.length) return out

  const active = rows.some((r) => r.kind === 'sequence') ? await activeSequenceIds() : new Set<string>()
  const started = Date.now()

  for (const r of rows) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      out.detail.push('stopped at the time budget; the rest goes next run')
      break
    }
    const due = r.due_at ? new Date(r.due_at) : null

    if (r.kind === 'sequence') {
      if (!r.sequence_id || !active.has(r.sequence_id)) {
        out.paused++
        continue
      }
    } else if (r.kind === 'follow_up' && due && due.getTime() < Date.now() - MISSED_GRACE_MS) {
      // A reminder for something that has already happened is not sent late.
      await db().from('sends').update({ status: 'cancelled', error: 'missed: due date passed while waiting' }).eq('id', r.id)
      out.cancelled++
      out.detail.push(`cancel ${r.email} ${r.template}: due ${r.due_at} has passed`)
      continue
    }

    const o = await sendTemplate({
      to: r.email,
      template: r.template,
      kind: r.kind,
      idempotencyKey: r.idempotency_key,
      vars: r.vars ?? {},
      contactId: r.contact_id,
      signupId: r.signup_id,
      offer: r.offer,
      campaign: r.campaign,
      sequenceId: r.sequence_id,
      enrollmentId: r.enrollment_id,
      stepNumber: r.step_number,
      // Sequence steps are sent on their day, never pre-scheduled, so a pause
      // or a stop always wins. Other kinds keep their scheduled time.
      scheduledAt: r.kind === 'sequence' ? null : due,
    })
    switch (o.status) {
      case 'sent': out.sent++; break
      case 'scheduled': out.scheduled++; break
      case 'queued': out.queued++; break
      case 'held': out.held++; break
      case 'failed': out.failed++; break
      case 'refused': out.refused++; break
      case 'cancelled': out.cancelled++; break
      case 'duplicate': out.duplicate++; break
    }
    out.detail.push(`${o.status} ${r.email} ${r.template}${o.reason ? `: ${o.reason}` : ''}`)
    if (r.kind === 'sequence' && r.enrollment_id && (o.status === 'sent' || o.status === 'duplicate' || o.status === 'refused')) {
      if (await completeIfDone(r.enrollment_id)) out.completed++
    }
    if (o.status === 'sent' || o.status === 'scheduled') await sleep(SPACING_MS)
  }
  return out
}
