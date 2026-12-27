'use server'

// Every form in the OS posts to one of these. Each one re-checks the owner
// session, does the work through the same lib/ functions the admin API uses,
// and comes back to a page with ?ok= or ?error= so nothing fails silently.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { env, testRecipients } from '@/lib/env'
import { site } from '@/config/site'
import { dispatch } from '@/lib/dispatch'
import { sendTemplate } from '@/lib/email/send'
import { buildVars } from '@/lib/email/vars'
import { requireOwner } from '@/lib/os/auth'
import { addNote, addTag, createContact, deleteNote, importContacts, removeTag, rowsFromCsv, updateContact } from '@/lib/os/contacts'
import { deleteMetric, logMetric, pullConnectors } from '@/lib/os/metrics'
import { addStep, createSequence, enroll, removeStep, resolveAudience, stopEnrollment, updateSequence } from '@/lib/os/sequences'
import { seedTemplatesFromFiles, upsertTemplate } from '@/lib/os/templates'
import { liftSuppression, removeSuppression, suppress } from '@/lib/suppression'
import { slug } from '@/lib/util'
import type { SequenceStatus } from '@/lib/db'

function s(fd: FormData, k: string, max = 4000): string {
  const v = fd.get(k)
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function list(fd: FormData, k: string): string[] {
  return s(fd, k)
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
}

function withMsg(path: string, kind: 'ok' | 'error' | 'warn', msg: string): string {
  const u = new URL(path, 'http://x')
  u.searchParams.set(kind, msg.slice(0, 300))
  return `${u.pathname}${u.search}`
}

/** Run work, then land on `back` with a message. redirect() stays outside the try so its signal is not swallowed. */
async function run(back: string, work: () => Promise<string | void>): Promise<never> {
  await requireOwner()
  let err: string | null = null
  let ok: string | undefined
  try {
    const r = await work()
    ok = typeof r === 'string' && r ? r : undefined
  } catch (e) {
    err = e instanceof Error ? e.message : String(e)
  }
  if (err) redirect(withMsg(back, 'error', err))
  redirect(ok ? withMsg(back, 'ok', ok) : back)
}

// ---- contacts ---------------------------------------------------------------

export async function createContactAction(fd: FormData) {
  await requireOwner()
  let id: string | null = null
  let err: string | null = null
  try {
    const r = await createContact({ email: s(fd, 'email', 320), name: s(fd, 'name', 120), tags: list(fd, 'tags'), source: 'manual', about: s(fd, 'about') })
    id = r.contact.id
  } catch (e) {
    err = e instanceof Error ? e.message : String(e)
  }
  if (err || !id) redirect(withMsg('/os/contacts', 'error', err ?? 'could not create'))
  revalidatePath('/os/contacts')
  redirect(`/os/contacts/${id}`)
}

export async function updateContactAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    await updateContact(id, { name: s(fd, 'name', 120), ig_username: s(fd, 'ig_username', 120), about: s(fd, 'about'), tags: list(fd, 'tags') })
    revalidatePath(`/os/contacts/${id}`)
    return 'Saved.'
  })
}

export async function addNoteAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    await addNote(id, s(fd, 'body', 8000), 'owner')
    revalidatePath(`/os/contacts/${id}`)
  })
}

export async function deleteNoteAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    await deleteNote(s(fd, 'note_id', 60))
    revalidatePath(`/os/contacts/${id}`)
  })
}

export async function tagAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    if (s(fd, 'remove') === '1') await removeTag(id, s(fd, 'tag', 60))
    else await addTag(id, s(fd, 'tag', 60))
    revalidatePath(`/os/contacts/${id}`)
  })
}

export async function suppressAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    const r = await suppress({ email: s(fd, 'email', 320), reason: s(fd, 'reason', 500) || 'suppressed by owner in the OS', source: 'manual' })
    revalidatePath(`/os/contacts/${id}`)
    return `No more mail to this address.${r.cancelled ? ` ${r.cancelled} scheduled email(s) cancelled.` : ''}`
  })
}

export async function unsuppressAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    const email = s(fd, 'email', 320)
    const force = s(fd, 'force') === '1'
    const ok = force ? await removeSuppression(email) : await liftSuppression(email)
    if (!ok) throw new Error('That suppression came from a bounce or a complaint. Use "remove anyway" only if you are sure the address is right.')
    revalidatePath(`/os/contacts/${id}`)
    return 'Address can receive mail again.'
  })
}

export async function sendNowAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    const email = s(fd, 'email', 320)
    const template = s(fd, 'template', 80)
    const name = s(fd, 'name', 120)
    const o = await sendTemplate({ to: email, template, kind: 'broadcast', campaign: `one-off-${new Date().toISOString().slice(0, 10)}`, idempotencyKey: `oneoff/${id}/${template}/${Date.now()}`, vars: buildVars({ email, name }), contactId: id })
    revalidatePath(`/os/contacts/${id}`)
    if (o.status === 'sent') return `Sent "${o.subject ?? template}".`
    throw new Error(`Not sent: ${o.status}${o.reason ? ` (${o.reason})` : ''}`)
  })
}

export async function enrollOneAction(fd: FormData) {
  const id = s(fd, 'id', 60)
  return run(`/os/contacts/${id}`, async () => {
    const r = await enroll(s(fd, 'sequence', 60), [id])
    revalidatePath(`/os/contacts/${id}`)
    if (r.enrolled) return `Enrolled.${r.immediate.length ? ` First step: ${r.immediate[0].status}.` : ''}`
    if (r.already) return 'Already enrolled in that sequence.'
    throw new Error(r.detail[0] ?? 'Not enrolled.')
  })
}

export async function importCsvAction(fd: FormData) {
  return run('/os/contacts/import', async () => {
    const file = fd.get('file')
    if (!(file instanceof File) || !file.size) throw new Error('Choose a CSV file first.')
    if (file.size > 5_000_000) throw new Error('That file is over 5 MB; split it.')
    const rows = rowsFromCsv(await file.text())
    if (!rows.length) throw new Error('No rows with an email column found. The first line must be a header that includes "email".')
    const offer = slug(s(fd, 'offer', 60)) || null
    const r = await importContacts(rows, { offer, tag: s(fd, 'tag', 60) || null, source: slug(s(fd, 'source', 60), 'import') })
    revalidatePath('/os/contacts')
    return `${r.total} rows: ${r.created} new, ${r.existing} already known${offer ? `, ${r.signups} new sign-ups for ${offer}` : ''}, ${r.invalid} invalid${r.invalid_rows.length ? ` (e.g. ${r.invalid_rows.slice(0, 3).join(', ')})` : ''}. Nothing was sent.`
  })
}

// ---- metrics ----------------------------------------------------------------

export async function logMetricAction(fd: FormData) {
  return run('/os/metrics', async () => {
    const preset = s(fd, 'preset', 80)
    const [pp, pm] = preset.includes('/') ? preset.split('/') : ['', '']
    const platform = s(fd, 'platform', 40) || pp
    const metric = s(fd, 'metric', 40) || pm
    const m = await logMetric({ platform, metric, value: s(fd, 'value', 40), day: s(fd, 'day', 10) || undefined, note: s(fd, 'note', 500) })
    revalidatePath('/os/metrics')
    return `Logged ${m.platform} ${m.metric} = ${m.value} for ${m.day}.`
  })
}

export async function deleteMetricAction(fd: FormData) {
  return run('/os/metrics', async () => {
    await deleteMetric(Number(s(fd, 'id', 20)))
    revalidatePath('/os/metrics')
  })
}

export async function pullMetricsAction() {
  return run('/os/metrics', async () => {
    const r = await pullConnectors()
    revalidatePath('/os/metrics')
    return Object.entries(r)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ')
  })
}

// ---- email: sequences, templates, dispatcher -------------------------------

export async function createSequenceAction(fd: FormData) {
  await requireOwner()
  let key: string | null = null
  let err: string | null = null
  try {
    const r = await createSequence({ key: s(fd, 'key', 60), name: s(fd, 'name', 120), description: s(fd, 'description', 2000) })
    key = r.key
  } catch (e) {
    err = e instanceof Error ? e.message : String(e)
  }
  if (err || !key) redirect(withMsg('/os/email', 'error', err ?? 'could not create'))
  revalidatePath('/os/email')
  redirect(`/os/email/sequences/${key}`)
}

export async function updateSequenceAction(fd: FormData) {
  const key = s(fd, 'key', 60)
  return run(`/os/email/sequences/${key}`, async () => {
    await updateSequence(key, { name: s(fd, 'name', 120), description: s(fd, 'description', 2000) })
    revalidatePath(`/os/email/sequences/${key}`)
    return 'Saved.'
  })
}

export async function setSequenceStatusAction(fd: FormData) {
  const key = s(fd, 'key', 60)
  return run(`/os/email/sequences/${key}`, async () => {
    const status = s(fd, 'status', 20) as SequenceStatus
    await updateSequence(key, { status })
    revalidatePath('/os/email')
    revalidatePath(`/os/email/sequences/${key}`)
    return status === 'active' ? 'Active. Due steps go out on the daily run, or now with "Run the dispatcher".' : `Now ${status}.`
  })
}

export async function addStepAction(fd: FormData) {
  const key = s(fd, 'key', 60)
  return run(`/os/email/sequences/${key}`, async () => {
    await addStep(key, { template: s(fd, 'template', 80), delay_days: Number(s(fd, 'delay_days', 10) || 0) })
    revalidatePath(`/os/email/sequences/${key}`)
  })
}

export async function removeStepAction(fd: FormData) {
  const key = s(fd, 'key', 60)
  return run(`/os/email/sequences/${key}`, async () => {
    await removeStep(key, Number(s(fd, 'step_number', 5)))
    revalidatePath(`/os/email/sequences/${key}`)
  })
}

export async function enrollAudienceAction(fd: FormData) {
  const key = s(fd, 'key', 60)
  return run(`/os/email/sequences/${key}`, async () => {
    const who = await resolveAudience({ offer: s(fd, 'offer', 60) || null, tag: s(fd, 'tag', 60) || null, emails: list(fd, 'emails') })
    if (!who.ids.length) throw new Error(`Nobody matched.${who.skipped.length ? ` ${who.skipped.slice(0, 3).join('; ')}` : ''}`)
    if (s(fd, 'confirm') !== 'yes') throw new Error(`${who.ids.length} people match. Tick "I have checked the count" and submit again to enrol them.`)
    const r = await enroll(key, who.ids)
    revalidatePath(`/os/email/sequences/${key}`)
    const first = r.immediate.filter((o) => o.status === 'sent').length
    const held = r.immediate.filter((o) => o.status === 'held').length
    return `Enrolled ${r.enrolled}, already in ${r.already}, suppressed ${r.suppressed}${r.failed ? `, failed ${r.failed}` : ''}.${first ? ` ${first} first-step email(s) sent now.` : ''}${held ? ` ${held} held (sending is not live).` : ''}${who.skipped.length ? ` Skipped: ${who.skipped.slice(0, 3).join('; ')}.` : ''}`
  })
}

export async function stopEnrollmentAction(fd: FormData) {
  const key = s(fd, 'key', 60)
  return run(`/os/email/sequences/${key}`, async () => {
    const r = await stopEnrollment(s(fd, 'enrollment_id', 60), 'stopped by owner')
    revalidatePath(`/os/email/sequences/${key}`)
    return `Stopped. ${r.cancelled} pending step(s) cancelled.`
  })
}

export async function saveTemplateAction(fd: FormData) {
  const key = slug(s(fd, 'key', 80))
  return run(`/os/email/templates/${key}`, async () => {
    await upsertTemplate({ key, subject: s(fd, 'subject', 300), preheader: s(fd, 'preheader', 300), body_md: s(fd, 'body', 50_000), by: 'owner' })
    revalidatePath(`/os/email/templates/${key}`)
    revalidatePath('/os/email')
    return 'Saved. Every future send of this template uses the new text.'
  })
}

export async function newTemplateAction(fd: FormData) {
  await requireOwner()
  const key = slug(s(fd, 'key', 80))
  if (!key) redirect(withMsg('/os/email', 'error', 'A key is required: lowercase letters, digits and dashes.'))
  redirect(`/os/email/templates/${key}`)
}

export async function seedTemplatesAction() {
  return run('/os/email', async () => {
    const r = await seedTemplatesFromFiles('owner')
    revalidatePath('/os/email')
    return `Seeded ${r.seeded.length} template(s) from the files${r.kept.length ? `; ${r.kept.length} already in the database were left as they are` : ''}.`
  })
}

export async function sendTestAction(fd: FormData) {
  const template = s(fd, 'template', 80)
  const back = s(fd, 'back', 200) || `/os/email/templates/${template}`
  return run(back, async () => {
    const to = s(fd, 'to', 320) || [...testRecipients()][0] || site.replyTo() || ''
    if (!to) throw new Error('No address: set TEST_RECIPIENTS or type one.')
    const o = await sendTemplate({ to, template, kind: 'test', idempotencyKey: `test/${template}/${to}/${Date.now()}`, vars: buildVars({ email: to, name: env('OWNER_NAME') ?? 'Errol' }) })
    if (o.status === 'sent') return `Test sent to ${to}: "${o.subject}".`
    throw new Error(`Not sent: ${o.status}${o.reason ? ` (${o.reason})` : ''}`)
  })
}

export async function runDispatcherAction(fd: FormData) {
  const back = s(fd, 'back', 200) || '/os/email'
  return run(back, async () => {
    const r = await dispatch({ limit: 200 })
    revalidatePath('/os/email')
    revalidatePath('/os')
    return `Dispatcher: ${r.scanned} looked at, ${r.sent} sent, ${r.scheduled} scheduled, ${r.held} held, ${r.queued} still queued, ${r.paused} waiting on a paused sequence, ${r.failed} failed, ${r.completed} enrolment(s) completed.`
  })
}
