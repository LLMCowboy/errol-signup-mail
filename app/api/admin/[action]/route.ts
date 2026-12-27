// The admin API: everything the OS screens can do, for scripts and for
// Claude. Bearer ADMIN_SECRET on every request. Full reference: docs/api.md.
//
// Every send still passes the gate in lib/email/send.ts. This API cannot
// reach a stranger while SEND_LIVE is not "true".
import { NextResponse, type NextRequest } from 'next/server'
import { getOffer, offerList } from '@/config/offers'
import { isAdmin, unauthorized } from '@/lib/auth'
import { db, must, type SequenceStatus } from '@/lib/db'
import { dispatch } from '@/lib/dispatch'
import { sendTemplate, type SendOutcome } from '@/lib/email/send'
import { isTemplateName, listTemplates, renderEmail, resolveTemplate, unresolvedTokens } from '@/lib/email/template'
import { buildVars } from '@/lib/email/vars'
import { addNote, addTag, allTags, createContact, findContactByEmail, getContact, importContacts, listContacts, removeTag, updateContact } from '@/lib/os/contacts'
import { latestAll, logMetric, pullConnectors, recentEntries, series } from '@/lib/os/metrics'
import { createSequence, enroll, getSequence, listEnrollments, listSequences, resolveAudience, setSteps, stepStats, stopEnrollment, updateSequence } from '@/lib/os/sequences'
import { seedTemplatesFromFiles, upsertTemplate } from '@/lib/os/templates'
import { handleSignup } from '@/lib/signup'
import { getSuppression, liftSuppression, removeSuppression, suppress } from '@/lib/suppression'
import { looksLikeEmail, normalizeEmail, sleep, slug, str } from '@/lib/util'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type J = Record<string, unknown>
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status })
const ok = (body: J) => NextResponse.json({ ok: true, ...body })
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x, 320)).filter(Boolean) : typeof v === 'string' ? v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : [])
const num = (v: unknown, d: number, min: number, max: number) => Math.min(Math.max(Number(v) || d, min), max)

export async function GET(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  if (!isAdmin(req)) return unauthorized()
  const { action } = await ctx.params
  if (action !== 'stats') return bad('GET is only for stats; POST everything else', 405)
  return stats()
}

async function stats() {
  const contacts = await db().from('contacts').select('id', { count: 'exact', head: true })
  const suppressions = await db().from('suppressions').select('email', { count: 'exact', head: true })
  const signups = must(await db().from('signups').select('offer'), 'signups read') as Array<{ offer: string }>
  const perOffer: Record<string, number> = {}
  for (const s of signups) perOffer[s.offer] = (perOffer[s.offer] ?? 0) + 1
  const counts = must(await db().from('send_counts').select('*'), 'send_counts read')
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const last24 = await db().from('sends').select('id', { count: 'exact', head: true }).gte('created_at', since).in('status', ['sent', 'scheduled'])
  const failures = must(await db().from('sends').select('email,template,status,error,created_at').in('status', ['failed', 'refused']).order('created_at', { ascending: false }).limit(10), 'sends read')
  const waiting = await db().from('sends').select('id', { count: 'exact', head: true }).in('status', ['held', 'queued'])
  const delivery = must(await db().from('sends').select('delivery_status').not('delivery_status', 'is', null), 'sends read') as Array<{ delivery_status: string }>
  const perDelivery: Record<string, number> = {}
  for (const d of delivery) perDelivery[d.delivery_status] = (perDelivery[d.delivery_status] ?? 0) + 1
  const campaigns = must(await db().from('campaign_stats').select('*').order('first_at', { ascending: false }).limit(20), 'campaign_stats read')
  return ok({
    contacts: contacts.count ?? 0,
    signups_per_offer: perOffer,
    suppressions: suppressions.count ?? 0,
    sends_by_offer_kind_status: counts,
    sent_or_scheduled_last_24h: last24.count ?? 0,
    waiting_held_or_queued: waiting.count ?? 0,
    delivery_status_counts: perDelivery,
    recent_failures: failures,
    campaigns,
  })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  if (!isAdmin(req)) return unauthorized()
  const { action } = await ctx.params
  const b = (await req.json().catch(() => ({}))) as J

  try {
    switch (action) {
      // ---- email: templates, tests, broadcasts, dispatcher -----------------
      case 'stats':
        return stats()

      case 'offers':
        return ok({ offers: offerList() })

      case 'preview': {
        const template = str(b.template, 80)
        if (!isTemplateName(template)) return bad('template is required (a key from templates.list)')
        const offer = b.offer ? getOffer(slug(b.offer)) : null
        if (b.offer && !offer) return bad('unknown offer')
        const email = str(b.email, 320) || 'reader@example.com'
        const vars = buildVars({ email, name: str(b.name, 80) || 'Reader', offer })
        const r = await renderEmail(template, vars)
        return ok({ subject: r.subject, preheader: r.preheader, text: r.text, html: r.html, unresolved: unresolvedTokens(`${r.subject}\n${r.text}`) })
      }

      case 'send-test': {
        const template = str(b.template, 80)
        const to = normalizeEmail(str(b.to, 320))
        if (!isTemplateName(template)) return bad('template is required')
        if (!looksLikeEmail(to)) return bad('to must be an email address')
        const offer = b.offer ? getOffer(slug(b.offer)) : null
        if (b.offer && !offer) return bad('unknown offer')
        const vars = buildVars({ email: to, name: str(b.name, 80), offer })
        const r = await renderEmail(template, vars)
        const o = await sendTemplate({ to, template, kind: 'test', idempotencyKey: `test/${template}/${to}/${Date.now()}`, vars, offer: offer?.slug ?? null })
        return NextResponse.json({ ok: o.status === 'sent', ...o, unresolved: unresolvedTokens(`${r.subject}\n${r.text}`) })
      }

      case 'signup': {
        const offer = getOffer(slug(b.offer))
        if (!offer) return bad('unknown offer')
        const r = await handleSignup({
          offer: offer.slug,
          email: str(b.email, 320),
          name: str(b.name, 120),
          note: str(b.note, 4000),
          source: 'admin',
          tags: strs(b.tags).map((t) => slug(t)).filter(Boolean),
          sendWelcome: b.sendWelcome !== false,
        })
        return NextResponse.json(r, { status: r.ok ? 200 : 400 })
      }

      case 'import':
      case 'contacts.import': {
        const rows = Array.isArray(b.rows) ? (b.rows as J[]) : []
        if (!rows.length) return bad('rows is required: [{ email, name? }]')
        if (rows.length > 500) return bad('at most 500 rows per call')
        const offer = b.offer ? getOffer(slug(b.offer)) : null
        if (b.offer && !offer) return bad('unknown offer')
        const r = await importContacts(
          rows.map((x) => ({ email: str(x.email, 320), name: str(x.name, 120) })),
          { offer: offer?.slug ?? null, tag: str(b.tag, 60) || null, source: slug(b.source, 'import', 40) },
        )
        return ok({ ...r, note: 'nothing was sent' })
      }

      case 'broadcast': {
        const template = str(b.template, 80)
        const campaign = slug(b.campaign, '', 60)
        const offer = getOffer(slug(b.offer))
        const tag = slug(b.tag, '', 40)
        const dry = b.dry !== false
        const limit = num(b.limit, 50, 1, 200)
        if (!isTemplateName(template)) return bad('template is required')
        if (!campaign) return bad('campaign is required: a short name like reengage-2027-01; it keys the ledger so a re-run never sends twice')
        if (!offer) return bad('offer is required')

        let q = db().from('signups').select('id, contact_id, tags, contacts!inner(id, email, name)').eq('offer', offer.slug)
        if (tag) q = q.contains('tags', [tag])
        const signups = must(await q.order('created_at', { ascending: true }), 'signups read') as Array<{ id: string; contact_id: string; tags: string[]; contacts: { id: string; email: string; name: string | null } | { id: string; email: string; name: string | null }[] }>
        const suppressed = new Set(((must(await db().from('suppressions').select('email'), 'suppressions read')) as Array<{ email: string }>).map((s) => s.email.toLowerCase()))
        const already = new Set(((must(await db().from('sends').select('contact_id').eq('campaign', campaign), 'sends read')) as Array<{ contact_id: string | null }>).map((s) => s.contact_id).filter(Boolean) as string[])

        const targets: Array<{ contactId: string; email: string; name: string | null; signupId: string }> = []
        for (const s of signups) {
          const c = Array.isArray(s.contacts) ? s.contacts[0] : s.contacts
          if (!c) continue
          if (suppressed.has(c.email.toLowerCase()) || already.has(c.id)) continue
          targets.push({ contactId: c.id, email: c.email, name: c.name, signupId: s.id })
        }
        if (dry) {
          const sample = targets.slice(0, 5).map((t) => t.email.replace(/^(.{2}).*(@.*)$/, '$1***$2'))
          return ok({ dry: true, campaign, template, offer: offer.slug, tag: tag || null, remaining: targets.length, already_in_campaign: already.size, sample })
        }
        const tally: Record<string, number> = {}
        const started = Date.now()
        let done = 0
        const detail: string[] = []
        for (const t of targets.slice(0, limit)) {
          if (Date.now() - started > 45_000) break
          const vars = buildVars({ email: t.email, name: t.name, offer })
          const o: SendOutcome = await sendTemplate({ to: t.email, template, kind: 'broadcast', idempotencyKey: `broadcast/${campaign}/${t.contactId}`, vars, contactId: t.contactId, signupId: t.signupId, offer: offer.slug, campaign })
          tally[o.status] = (tally[o.status] ?? 0) + 1
          done++
          if (o.status !== 'sent' && detail.length < 20) detail.push(`${o.status} ${t.email}: ${o.reason ?? ''}`)
          if (o.status === 'sent') await sleep(125)
        }
        return ok({ dry: false, campaign, processed: done, remaining: targets.length - done, tally, detail })
      }

      case 'release':
      case 'dispatch': {
        const r = await dispatch({ limit: num(b.limit, 100, 1, 300) })
        return ok({ ...r })
      }

      case 'suppress': {
        const email = normalizeEmail(str(b.email, 320))
        if (!looksLikeEmail(email)) return bad('email is required')
        const r = await suppress({ email, reason: str(b.reason, 500) || 'suppressed by admin', source: 'manual' })
        return ok({ ...r, now: await getSuppression(email) })
      }

      case 'suppressions.remove': {
        const email = normalizeEmail(str(b.email, 320))
        if (!looksLikeEmail(email)) return bad('email is required')
        const removed = b.force === true ? await removeSuppression(email) : await liftSuppression(email)
        return ok({ removed, note: removed ? 'address can receive mail again' : 'not removed: a bounce or complaint needs force:true, and only if the address is known to be right' })
      }

      // ---- contacts ----------------------------------------------------------
      case 'contacts.search': {
        const r = await listContacts({ q: str(b.q, 120), tag: str(b.tag, 60), limit: num(b.limit, 50, 1, 500), offset: num(b.offset, 0, 0, 100_000) })
        return ok({ ...r })
      }

      case 'contacts.get': {
        let id = str(b.id, 60)
        if (!id && b.email) id = (await findContactByEmail(str(b.email, 320)))?.id ?? ''
        if (!id) return bad('id or email is required')
        const d = await getContact(id)
        if (!d) return bad('no such contact', 404)
        return ok({ ...d })
      }

      case 'contacts.create': {
        const r = await createContact({ email: str(b.email, 320), name: str(b.name, 120), tags: strs(b.tags), source: slug(b.source, 'claude', 40), about: str(b.about, 4000) || null, ig_username: str(b.ig_username, 120) || null })
        return ok({ ...r })
      }

      case 'contacts.update': {
        const id = str(b.id, 60)
        if (!id) return bad('id is required')
        await updateContact(id, {
          ...(b.name !== undefined ? { name: str(b.name, 120) } : {}),
          ...(b.ig_username !== undefined ? { ig_username: str(b.ig_username, 120) } : {}),
          ...(b.about !== undefined ? { about: str(b.about, 4000) } : {}),
          ...(b.tags !== undefined ? { tags: strs(b.tags) } : {}),
        })
        return ok({ id })
      }

      case 'contacts.note': {
        const id = str(b.id, 60)
        if (!id) return bad('id is required')
        const n = await addNote(id, str(b.body, 8000), str(b.author, 20) || 'claude')
        return ok({ note: n })
      }

      case 'contacts.tag': {
        const id = str(b.id, 60)
        if (!id) return bad('id is required')
        for (const t of strs(b.add)) await addTag(id, t)
        for (const t of strs(b.remove)) await removeTag(id, t)
        return ok({ id })
      }

      case 'contacts.tags':
        return ok({ tags: await allTags() })

      // ---- metrics -----------------------------------------------------------
      case 'metrics.log': {
        const m = await logMetric({ platform: str(b.platform, 40), metric: str(b.metric, 40), value: str(b.value, 40), day: str(b.day, 10) || undefined, source: str(b.source, 20) || 'claude', note: str(b.note, 500) || null })
        return ok({ metric: m })
      }

      case 'metrics.latest':
        return ok({ latest: await latestAll() })

      case 'metrics.series':
        return ok({ series: await series(str(b.platform, 40), str(b.metric, 40), num(b.days, 90, 1, 3650)) })

      case 'metrics.recent':
        return ok({ recent: await recentEntries(num(b.limit, 60, 1, 500)) })

      case 'metrics.pull':
        return ok({ report: await pullConnectors() })

      // ---- sequences ---------------------------------------------------------
      case 'sequences.list':
        return ok({ sequences: await listSequences() })

      case 'sequences.get': {
        const seq = await getSequence(str(b.key, 60))
        if (!seq) return bad('no such sequence', 404)
        return ok({ sequence: seq, step_stats: await stepStats(seq.id), enrollments: await listEnrollments(seq.id, num(b.limit, 50, 1, 500)) })
      }

      case 'sequences.create': {
        const seq = await createSequence({ key: str(b.key, 60), name: str(b.name, 120), description: str(b.description, 2000) || null })
        if (Array.isArray(b.steps)) await setSteps(seq.key, (b.steps as J[]).map((s) => ({ template: str(s.template, 80), delay_days: Number(s.delay_days ?? 0) })))
        return ok({ sequence: await getSequence(seq.key) })
      }

      case 'sequences.update': {
        const key = str(b.key, 60)
        if (!key) return bad('key is required')
        await updateSequence(key, {
          ...(b.name !== undefined ? { name: str(b.name, 120) } : {}),
          ...(b.description !== undefined ? { description: str(b.description, 2000) } : {}),
          ...(b.status !== undefined ? { status: str(b.status, 20) as SequenceStatus } : {}),
        })
        return ok({ sequence: await getSequence(key) })
      }

      case 'sequences.steps': {
        const key = str(b.key, 60)
        if (!key) return bad('key is required')
        if (!Array.isArray(b.steps)) return bad('steps is required: [{ template, delay_days }] in order; it replaces the list')
        const steps = await setSteps(key, (b.steps as J[]).map((s) => ({ template: str(s.template, 80), delay_days: Number(s.delay_days ?? 0) })))
        return ok({ steps })
      }

      case 'sequences.enroll': {
        const key = str(b.key, 60)
        if (!key) return bad('key is required')
        const who = await resolveAudience({ offer: str(b.offer, 60) || null, tag: str(b.tag, 60) || null, emails: strs(b.emails), contactIds: strs(b.contactIds) })
        if (b.confirm !== true) return ok({ dry: true, would_enroll: who.ids.length, skipped: who.skipped, note: 'send again with confirm:true to enrol' })
        const r = await enroll(key, who.ids)
        return ok({ dry: false, ...r, skipped: who.skipped })
      }

      case 'sequences.stop': {
        const id = str(b.enrollment_id, 60)
        if (!id) return bad('enrollment_id is required')
        return ok({ ...(await stopEnrollment(id, str(b.reason, 500) || 'stopped by claude')) })
      }

      // ---- templates ---------------------------------------------------------
      case 'templates.list':
        return ok({ templates: await listTemplates() })

      case 'templates.get': {
        const t = await resolveTemplate(str(b.key, 80))
        if (!t) return bad('no such template', 404)
        return ok({ template: t })
      }

      case 'templates.save': {
        const t = await upsertTemplate({ key: str(b.key, 80), subject: str(b.subject, 300), preheader: str(b.preheader, 300), body_md: typeof b.body_md === 'string' ? b.body_md.slice(0, 50_000) : '', by: str(b.by, 20) || 'claude' })
        return ok({ template: t })
      }

      case 'templates.seed':
        return ok({ ...(await seedTemplatesFromFiles('claude')) })

      default:
        return bad(`unknown action "${action}"; see docs/api.md`, 404)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[admin/${action}]`, message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}
