// Sequences: an ordered list of templates with delays in days. Enrolling a
// person writes one ledger row per step with its due date. Step 1 with no
// delay goes out at once; every later step is sent by the daily dispatcher
// when it is due and while the sequence is active. Pausing a sequence stops
// the dispatcher; stopping an enrolment cancels its remaining rows; an
// unsubscribe cancels everything for that address.
import { db, must, type EnrollmentRow, type SequenceRow, type SequenceStepRow, type SequenceStatus } from '@/lib/db'
import { sendTemplate, type SendOutcome } from '@/lib/email/send'
import { isTemplateName } from '@/lib/email/template'
import { buildVars } from '@/lib/email/vars'
import { getSuppression } from '@/lib/suppression'
import { looksLikeEmail, normalizeEmail, slug } from '@/lib/util'

export type SequenceWithSteps = SequenceRow & { steps: SequenceStepRow[] }

export type SequenceSummary = SequenceRow & {
  steps: number
  enrolled: number
  active: number
  sent: number
  delivered: number
  opened: number
  clicked: number
  bounced: number
  waiting: number
  unsubscribed: number
}

export type StepStats = { step_number: number; planned: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; waiting: number; failed: number }

const KEY_RE = /^[a-z0-9][a-z0-9-]{1,59}$/

export async function listSequences(): Promise<SequenceSummary[]> {
  const seqs = must(await db().from('sequences').select('*').order('created_at', { ascending: false }), 'sequences read') as SequenceRow[]
  if (!seqs.length) return []
  const steps = must(await db().from('sequence_steps').select('sequence_id'), 'steps read') as Array<{ sequence_id: string }>
  const enr = must(await db().from('enrollments').select('sequence_id,status'), 'enrollments read') as Array<{ sequence_id: string; status: string }>
  const stats = must(await db().from('sequence_stats').select('*'), 'sequence_stats read') as Array<StepStats & { sequence_id: string }>
  const unsub = must(await db().from('sequence_unsubscribes').select('*'), 'sequence_unsubscribes read') as Array<{ sequence_id: string; unsubscribed: number }>
  return seqs.map((s) => {
    const st = stats.filter((x) => x.sequence_id === s.id)
    const sum = (k: keyof StepStats) => st.reduce((a, x) => a + Number(x[k] ?? 0), 0)
    return {
      ...s,
      steps: steps.filter((x) => x.sequence_id === s.id).length,
      enrolled: enr.filter((x) => x.sequence_id === s.id).length,
      active: enr.filter((x) => x.sequence_id === s.id && x.status === 'active').length,
      sent: sum('sent'),
      delivered: sum('delivered'),
      opened: sum('opened'),
      clicked: sum('clicked'),
      bounced: sum('bounced'),
      waiting: sum('waiting'),
      unsubscribed: unsub.find((x) => x.sequence_id === s.id)?.unsubscribed ?? 0,
    }
  })
}

export async function getSequence(key: string): Promise<SequenceWithSteps | null> {
  const r = await db().from('sequences').select('*').eq('key', key).maybeSingle()
  if (r.error) throw new Error(`sequences read: ${r.error.message}`)
  const seq = (r.data as SequenceRow | null) ?? null
  if (!seq) return null
  const steps = must(await db().from('sequence_steps').select('*').eq('sequence_id', seq.id).order('step_number'), 'steps read') as SequenceStepRow[]
  return { ...seq, steps }
}

export async function createSequence(i: { key: string; name: string; description?: string | null }): Promise<SequenceRow> {
  const key = slug(i.key)
  if (!KEY_RE.test(key)) throw new Error('key: 2 to 60 lowercase letters, digits and dashes (e.g. new-follower-welcome)')
  if (!i.name.trim()) throw new Error('name is required')
  const ins = await db().from('sequences').insert({ key, name: i.name.trim().slice(0, 120), description: i.description?.trim().slice(0, 2000) || null }).select('*').single()
  if (ins.error) throw new Error(ins.error.code === '23505' ? `a sequence with key "${key}" already exists` : `sequences insert: ${ins.error.message}`)
  return ins.data as SequenceRow
}

export async function updateSequence(key: string, patch: { name?: string; description?: string | null; status?: SequenceStatus }): Promise<void> {
  const p: Record<string, unknown> = {}
  if (patch.name !== undefined) p.name = patch.name.trim().slice(0, 120)
  if (patch.description !== undefined) p.description = (patch.description ?? '').trim().slice(0, 2000) || null
  if (patch.status !== undefined) {
    if (!['draft', 'active', 'paused', 'archived'].includes(patch.status)) throw new Error('status must be draft, active, paused or archived')
    p.status = patch.status
  }
  if (!Object.keys(p).length) return
  const r = await db().from('sequences').update(p).eq('key', key)
  if (r.error) throw new Error(`sequences update: ${r.error.message}`)
}

/** Replace the step list. Existing ledger rows keep their step numbers; new enrolments use the new list. */
export async function setSteps(key: string, steps: Array<{ template: string; delay_days: number }>): Promise<SequenceStepRow[]> {
  const seq = await getSequence(key)
  if (!seq) throw new Error(`no sequence "${key}"`)
  const clean = steps
    .map((s) => ({ template: String(s.template ?? '').trim(), delay_days: Number(s.delay_days) }))
    .filter((s) => s.template)
  for (const s of clean) {
    if (!isTemplateName(s.template)) throw new Error(`bad template name: ${s.template}`)
    if (!Number.isFinite(s.delay_days) || s.delay_days < 0 || s.delay_days > 365) throw new Error(`delay for ${s.template} must be 0 to 365 days`)
  }
  const del = await db().from('sequence_steps').delete().eq('sequence_id', seq.id)
  if (del.error) throw new Error(`steps delete: ${del.error.message}`)
  if (!clean.length) return []
  return must(
    await db()
      .from('sequence_steps')
      .insert(clean.map((s, i) => ({ sequence_id: seq.id, step_number: i + 1, template: s.template, delay_days: s.delay_days })))
      .select('*')
      .order('step_number'),
    'steps insert',
  ) as SequenceStepRow[]
}

export async function addStep(key: string, step: { template: string; delay_days: number }): Promise<SequenceStepRow[]> {
  const seq = await getSequence(key)
  if (!seq) throw new Error(`no sequence "${key}"`)
  return setSteps(key, [...seq.steps.map((s) => ({ template: s.template, delay_days: Number(s.delay_days) })), step])
}

export async function removeStep(key: string, stepNumber: number): Promise<SequenceStepRow[]> {
  const seq = await getSequence(key)
  if (!seq) throw new Error(`no sequence "${key}"`)
  return setSteps(
    key,
    seq.steps.filter((s) => s.step_number !== stepNumber).map((s) => ({ template: s.template, delay_days: Number(s.delay_days) })),
  )
}

/** Resolve "who" into contact ids: an offer, a tag, pasted emails, or explicit ids. Suppressed addresses are left out. */
export async function resolveAudience(a: { offer?: string | null; tag?: string | null; emails?: string[]; contactIds?: string[] }): Promise<{ ids: string[]; skipped: string[] }> {
  const ids = new Set<string>(a.contactIds ?? [])
  const skipped: string[] = []
  const offer = slug(a.offer)
  const tag = slug(a.tag)
  if (offer || tag) {
    if (offer) {
      let q = db().from('signups').select('contact_id,tags').eq('offer', offer)
      if (tag) q = q.contains('tags', [tag])
      for (const r of must(await q, 'signups read') as Array<{ contact_id: string }>) ids.add(r.contact_id)
    }
    if (tag) {
      for (const r of must(await db().from('contacts').select('id').contains('tags', [tag]), 'contacts read') as Array<{ id: string }>) ids.add(r.id)
      if (!offer) for (const r of must(await db().from('signups').select('contact_id').contains('tags', [tag]), 'signups read') as Array<{ contact_id: string }>) ids.add(r.contact_id)
    }
  }
  for (const raw of a.emails ?? []) {
    const email = normalizeEmail(raw)
    if (!looksLikeEmail(email)) {
      if (raw.trim()) skipped.push(`${raw.trim()}: not an email address`)
      continue
    }
    const c = await db().from('contacts').select('id').eq('email', email).maybeSingle()
    if (c.data) ids.add((c.data as { id: string }).id)
    else skipped.push(`${email}: not a contact yet (add them first)`)
  }
  return { ids: [...ids], skipped }
}

export type EnrollResult = { enrolled: number; already: number; suppressed: number; failed: number; immediate: SendOutcome[]; detail: string[] }

export async function enroll(key: string, contactIds: string[]): Promise<EnrollResult> {
  const seq = await getSequence(key)
  if (!seq) throw new Error(`no sequence "${key}"`)
  if (!seq.steps.length) throw new Error(`sequence "${key}" has no steps yet`)
  const out: EnrollResult = { enrolled: 0, already: 0, suppressed: 0, failed: 0, immediate: [], detail: [] }

  for (const contactId of contactIds) {
    const c = await db().from('contacts').select('id,email,name').eq('id', contactId).maybeSingle()
    const contact = c.data as { id: string; email: string; name: string | null } | null
    if (!contact) {
      out.failed++
      continue
    }
    if (await getSuppression(contact.email)) {
      out.suppressed++
      out.detail.push(`${contact.email}: suppressed, not enrolled`)
      continue
    }
    const ins = await db().from('enrollments').insert({ sequence_id: seq.id, contact_id: contact.id }).select('*').single()
    if (ins.error) {
      if (ins.error.code === '23505') {
        out.already++
        continue
      }
      out.failed++
      out.detail.push(`${contact.email}: ${ins.error.message}`)
      continue
    }
    const e = ins.data as EnrollmentRow
    const started = new Date(e.started_at).getTime()
    const vars = buildVars({ email: contact.email, name: contact.name, extra: { sequence_name: seq.name } })

    let cumulative = 0
    for (const step of seq.steps) {
      cumulative += Number(step.delay_days)
      const due = new Date(started + cumulative * 86_400_000)
      const idem = `seq/${e.id}/${step.step_number}`
      if (cumulative === 0) {
        const o = await sendTemplate({ to: contact.email, template: step.template, kind: 'sequence', idempotencyKey: idem, vars, contactId: contact.id, sequenceId: seq.id, enrollmentId: e.id, stepNumber: step.step_number })
        out.immediate.push(o)
      } else {
        const row = await db().from('sends').insert({
          email: contact.email,
          contact_id: contact.id,
          template: step.template,
          kind: 'sequence',
          idempotency_key: idem,
          status: 'queued',
          due_at: due.toISOString(),
          vars,
          sequence_id: seq.id,
          enrollment_id: e.id,
          step_number: step.step_number,
        })
        if (row.error && row.error.code !== '23505') out.detail.push(`${contact.email} step ${step.step_number}: ${row.error.message}`)
      }
    }
    out.enrolled++
  }
  return out
}

export async function stopEnrollment(id: string, reason = 'stopped by owner'): Promise<{ cancelled: number }> {
  const r = await db().from('enrollments').update({ status: 'stopped', stopped_reason: reason.slice(0, 500) }).eq('id', id).in('status', ['active'])
  if (r.error) throw new Error(`enrollments update: ${r.error.message}`)
  const c = await db().from('sends').update({ status: 'cancelled', error: `cancelled: ${reason}`.slice(0, 500) }).eq('enrollment_id', id).in('status', ['queued', 'held', 'failed']).select('id')
  if (c.error) throw new Error(`sends update: ${c.error.message}`)
  return { cancelled: (c.data ?? []).length }
}

/** Called by the dispatcher after a sequence send: mark the enrolment complete when nothing is left. */
export async function completeIfDone(enrollmentId: string): Promise<boolean> {
  const left = await db().from('sends').select('id', { count: 'exact', head: true }).eq('enrollment_id', enrollmentId).in('status', ['queued', 'held', 'failed'])
  if (left.error || (left.count ?? 0) > 0) return false
  await db().from('enrollments').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('id', enrollmentId).eq('status', 'active')
  return true
}

export async function stepStats(sequenceId: string): Promise<StepStats[]> {
  return must(await db().from('sequence_stats').select('*').eq('sequence_id', sequenceId).order('step_number'), 'sequence_stats read') as StepStats[]
}

export type EnrollmentListItem = EnrollmentRow & { contacts: { email: string; name: string | null } | null }

export async function listEnrollments(sequenceId: string, limit = 100): Promise<EnrollmentListItem[]> {
  return must(
    await db().from('enrollments').select('*, contacts(email,name)').eq('sequence_id', sequenceId).order('started_at', { ascending: false }).limit(limit),
    'enrollments read',
  ) as EnrollmentListItem[]
}

/** Sequences whose rows the dispatcher may send. */
export async function activeSequenceIds(): Promise<Set<string>> {
  const r = await db().from('sequences').select('id').eq('status', 'active')
  if (r.error) throw new Error(`sequences read: ${r.error.message}`)
  return new Set(((r.data ?? []) as Array<{ id: string }>).map((x) => x.id))
}
