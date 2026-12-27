// Suppression: the one place an address is retired from all future mail.
// Also cancels anything still scheduled at Resend for that address.
import { db, must } from '@/lib/db'
import { resendCancel } from '@/lib/email/resend'
import { normalizeEmail } from '@/lib/util'

export type SuppressSource = 'unsubscribe_link' | 'resend_bounce' | 'resend_complaint' | 'manual'

export type Suppression = { email: string; reason: string | null; source: SuppressSource; created_at: string }

export async function getSuppression(emailIn: string): Promise<Suppression | null> {
  const email = normalizeEmail(emailIn)
  const r = await db().from('suppressions').select('email,reason,source,created_at').eq('email', email).maybeSingle()
  if (r.error) throw new Error(`suppressions read: ${r.error.message}`)
  return (r.data as Suppression | null) ?? null
}

/** Cancel scheduled sends for an address and retire anything waiting. Returns how many were cancelled at Resend. */
export async function cancelPendingFor(emailIn: string, why: string): Promise<number> {
  const email = normalizeEmail(emailIn)
  const pending = must(
    await db().from('sends').select('id,status,provider_id').eq('email', email).in('status', ['scheduled', 'queued', 'held']),
    'sends read',
  ) as Array<{ id: string; status: string; provider_id: string | null }>

  let cancelled = 0
  for (const s of pending) {
    if (s.status === 'scheduled' && s.provider_id) {
      const ok = await resendCancel(s.provider_id).catch(() => false)
      if (ok) cancelled++
    }
    await db()
      .from('sends')
      .update({ status: 'cancelled', error: `cancelled: ${why}`.slice(0, 500) })
      .eq('id', s.id)
  }
  return cancelled
}

/**
 * Idempotent: a repeat is a no-op, so a retried webhook or a double-clicked
 * confirm button is safe.
 */
export async function suppress(args: { email: string; reason: string; source: SuppressSource }): Promise<{ inserted: boolean; cancelled: number }> {
  const email = normalizeEmail(args.email)
  const ins = await db()
    .from('suppressions')
    .upsert({ email, reason: args.reason.slice(0, 500), source: args.source }, { onConflict: 'email', ignoreDuplicates: true })
    .select('email')
  if (ins.error) throw new Error(`suppressions write: ${ins.error.message}`)
  const inserted = Array.isArray(ins.data) && ins.data.length > 0
  const cancelled = await cancelPendingFor(email, args.source)
  return { inserted, cancelled }
}

/** Used when a person signs up again after unsubscribing: a fresh, explicit opt-in. Never lifts a bounce or a complaint. */
export async function liftSuppression(emailIn: string): Promise<boolean> {
  const email = normalizeEmail(emailIn)
  const cur = await getSuppression(email)
  if (!cur) return false
  if (cur.source === 'resend_bounce' || cur.source === 'resend_complaint') return false
  const del = await db().from('suppressions').delete().eq('email', email)
  if (del.error) throw new Error(`suppressions delete: ${del.error.message}`)
  return true
}

/** Owner override: remove a suppression of any source. Use with care; a bounce usually means the address is wrong. */
export async function removeSuppression(emailIn: string): Promise<boolean> {
  const email = normalizeEmail(emailIn)
  const del = await db().from('suppressions').delete().eq('email', email).select('email')
  if (del.error) throw new Error(`suppressions delete: ${del.error.message}`)
  return (del.data ?? []).length > 0
}
