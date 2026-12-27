// The one path that sends. Everything that reaches Resend comes through here:
// the welcome on sign-up, scheduled follow-ups, broadcasts, test sends, and
// the dispatcher's retries.
//
// Order of checks for every send:
//   ledger row (unique idempotency key) -> suppressed? -> gate open? ->
//   postal address present? -> render -> Resend
//
// The ledger row is created BEFORE the Resend call, so a crash between the two
// leaves a 'queued' row the dispatcher retries, never a silent gap, and the
// unique key means the retry lands on the same row instead of sending twice.
import { site } from '@/config/site'
import { db, must, type SendKind, type SendRow, type SendStatus } from '@/lib/db'
import { isLive, isTestRecipient } from '@/lib/env'
import { resendSend } from '@/lib/email/resend'
import { renderEmail, type Rendered } from '@/lib/email/template'
import { oneClickLink } from '@/lib/email/unsubscribe'
import { getSuppression } from '@/lib/suppression'
import { looksLikeEmail, normalizeEmail } from '@/lib/util'

export const RESEND_SCHEDULE_HORIZON_MS = 30 * 24 * 60 * 60 * 1000

export type SendArgs = {
  to: string
  template: string
  kind: SendKind
  /** Names exactly one logical email, forever. welcome/<signup>/<n>, followup/<signup>/<template>, broadcast/<campaign>/<contact>. */
  idempotencyKey: string
  vars: Record<string, string>
  contactId?: string | null
  signupId?: string | null
  offer?: string | null
  campaign?: string | null
  /** In the future: handed to Resend with scheduled_at (if within 30 days), else queued for the dispatcher. */
  scheduledAt?: Date | null
  sequenceId?: string | null
  enrollmentId?: string | null
  stepNumber?: number | null
}

export type SendOutcome = {
  status: SendStatus | 'duplicate'
  rowId: string | null
  providerId?: string | null
  subject?: string
  reason?: string
}

const SETTLED: ReadonlySet<string> = new Set(['sent', 'scheduled', 'cancelled', 'refused'])

export async function sendTemplate(a: SendArgs): Promise<SendOutcome> {
  const email = normalizeEmail(a.to)
  if (!looksLikeEmail(email)) return { status: 'refused', rowId: null, reason: 'invalid email address' }

  // ---- 1. the ledger row -------------------------------------------------
  const found = await db().from('sends').select('*').eq('idempotency_key', a.idempotencyKey).maybeSingle()
  if (found.error) throw new Error(`sends read: ${found.error.message}`)
  let row = (found.data as SendRow | null) ?? null

  if (row && SETTLED.has(row.status)) {
    return { status: 'duplicate', rowId: row.id, providerId: row.provider_id, subject: row.subject ?? undefined, reason: `already ${row.status}` }
  }

  if (!row) {
    const ins = await db()
      .from('sends')
      .insert({
        email,
        contact_id: a.contactId ?? null,
        signup_id: a.signupId ?? null,
        offer: a.offer ?? null,
        template: a.template,
        kind: a.kind,
        campaign: a.campaign ?? null,
        idempotency_key: a.idempotencyKey,
        status: 'queued',
        due_at: a.scheduledAt ? a.scheduledAt.toISOString() : null,
        vars: a.vars,
        sequence_id: a.sequenceId ?? null,
        enrollment_id: a.enrollmentId ?? null,
        step_number: a.stepNumber ?? null,
      })
      .select('*')
      .single()
    if (ins.error) {
      if (ins.error.code === '23505') {
        // Lost a race with a concurrent identical request. Whoever won owns it.
        const again = await db().from('sends').select('id,status,provider_id,subject').eq('idempotency_key', a.idempotencyKey).maybeSingle()
        const r = again.data as Pick<SendRow, 'id' | 'status' | 'provider_id' | 'subject'> | null
        return { status: 'duplicate', rowId: r?.id ?? null, providerId: r?.provider_id, subject: r?.subject ?? undefined, reason: 'concurrent duplicate' }
      }
      throw new Error(`sends insert: ${ins.error.message}`)
    }
    row = ins.data as SendRow
  }
  const rowId = row.id

  const settle = async (status: SendStatus, reason: string): Promise<SendOutcome> => {
    await db().from('sends').update({ status, error: reason.slice(0, 500) }).eq('id', rowId)
    return { status, rowId, reason }
  }

  // ---- 2. suppression ----------------------------------------------------
  const sup = await getSuppression(email)
  if (sup) return settle('refused', `suppressed (${sup.source})`)

  // ---- 3. the send gate --------------------------------------------------
  // While SEND_LIVE is not "true", only TEST_RECIPIENTS receive mail. Others
  // are HELD, not dropped: /api/admin/release sends them once the gate opens.
  if (!isLive() && !isTestRecipient(email)) return settle('held', 'send gate closed (SEND_LIVE is not "true")')

  // ---- 4. the law --------------------------------------------------------
  if (!site.postalAddress() && !isTestRecipient(email)) return settle('refused', 'POSTAL_ADDRESS is not set; promotional email must carry one')
  const from = site.from()
  if (!from) return settle('failed', 'MAIL_FROM is not set')

  // ---- 5. render ---------------------------------------------------------
  let r: Rendered
  try {
    r = await renderEmail(a.template, a.vars)
  } catch (err) {
    return settle('failed', `render: ${err instanceof Error ? err.message : String(err)}`)
  }

  // ---- 6. timing ---------------------------------------------------------
  const now = Date.now()
  const schedule = a.scheduledAt && a.scheduledAt.getTime() > now + 60_000 ? a.scheduledAt : null
  if (schedule && schedule.getTime() - now > RESEND_SCHEDULE_HORIZON_MS) {
    await db().from('sends').update({ status: 'queued', subject: r.subject, error: null }).eq('id', rowId)
    return { status: 'queued', rowId, subject: r.subject, reason: 'more than 30 days out; the daily dispatcher will hand it to Resend in time' }
  }

  // ---- 7. send -----------------------------------------------------------
  await db().from('sends').update({ attempts: (row.attempts ?? 0) + 1 }).eq('id', rowId)
  try {
    const { id } = await resendSend({
      from,
      to: email,
      subject: r.subject,
      html: r.html,
      text: r.text,
      replyTo: site.replyTo() ?? null,
      unsubscribeUrl: oneClickLink(email),
      scheduledAt: schedule ? schedule.toISOString() : null,
      idempotencyKey: a.idempotencyKey,
      tags: { kind: a.kind, template: a.template, offer: a.offer ?? '', campaign: a.campaign ?? '' },
    })
    const status: SendStatus = schedule ? 'scheduled' : 'sent'
    must(
      await db()
        .from('sends')
        .update({ status, provider_id: id, subject: r.subject, error: null, sent_at: schedule ? null : new Date().toISOString() })
        .eq('id', rowId)
        .select('id'),
      'sends update',
    )
    return { status, rowId, providerId: id, subject: r.subject }
  } catch (err) {
    return settle('failed', err instanceof Error ? err.message : String(err))
  }
}
