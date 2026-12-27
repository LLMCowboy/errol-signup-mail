// The admin API the scripts call. Bearer ADMIN_SECRET on every request.
//
//   POST /api/admin/preview    { template, offer?, name?, email? }      render only
//   POST /api/admin/send-test  { template, to, offer?, name? }          one email, any status
//   POST /api/admin/signup     { offer, email, name?, note?, tags? }    same as the form
//   POST /api/admin/import     { offer, source, tags?, rows:[{email,name?}] }   no email sent
//   POST /api/admin/broadcast  { template, campaign, offer, tag?, limit?, dry? }
//   POST /api/admin/release    { limit? }                               run the dispatcher
//   POST /api/admin/suppress   { email, reason? }
//   GET  /api/admin/stats
//
// Every send still passes the gate in lib/email/send.ts. This API cannot
// reach a stranger while SEND_LIVE is not "true".
import { NextResponse, type NextRequest } from 'next/server'
import { getOffer, offerList } from '@/config/offers'
import { isAdmin, unauthorized } from '@/lib/auth'
import { db, must } from '@/lib/db'
import { dispatch } from '@/lib/dispatch'
import { sendTemplate, type SendOutcome } from '@/lib/email/send'
import { isTemplateName, renderEmail, unresolvedTokens } from '@/lib/email/template'
import { buildVars } from '@/lib/email/vars'
import { handleSignup } from '@/lib/signup'
import { getSuppression, suppress } from '@/lib/suppression'
import { looksLikeEmail, normalizeEmail, sleep, slug, str } from '@/lib/util'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type J = Record<string, unknown>
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status })

export async function GET(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  if (!isAdmin(req)) return unauthorized()
  const { action } = await ctx.params
  if (action !== 'stats') return bad('unknown action', 404)

  const contacts = await db().from('contacts').select('id', { count: 'exact', head: true })
  const suppressions = await db().from('suppressions').select('email', { count: 'exact', head: true })
  const signups = must(await db().from('signups').select('offer'), 'signups read') as Array<{ offer: string }>
  const perOffer: Record<string, number> = {}
  for (const s of signups) perOffer[s.offer] = (perOffer[s.offer] ?? 0) + 1
  const counts = must(await db().from('send_counts').select('*'), 'send_counts read')
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const last24 = await db().from('sends').select('id', { count: 'exact', head: true }).gte('created_at', since).in('status', ['sent', 'scheduled'])
  const failures = must(
    await db().from('sends').select('email,template,status,error,created_at').in('status', ['failed', 'refused']).order('created_at', { ascending: false }).limit(10),
    'sends read',
  )
  const waiting = await db().from('sends').select('id', { count: 'exact', head: true }).in('status', ['held', 'queued'])
  const delivery = must(await db().from('sends').select('delivery_status').not('delivery_status', 'is', null), 'sends read') as Array<{ delivery_status: string }>
  const perDelivery: Record<string, number> = {}
  for (const d of delivery) perDelivery[d.delivery_status] = (perDelivery[d.delivery_status] ?? 0) + 1

  return NextResponse.json({
    ok: true,
    contacts: contacts.count ?? 0,
    signups_per_offer: perOffer,
    suppressions: suppressions.count ?? 0,
    sends_by_offer_kind_status: counts,
    sent_or_scheduled_last_24h: last24.count ?? 0,
    waiting_held_or_queued: waiting.count ?? 0,
    delivery_status_counts: perDelivery,
    recent_failures: failures,
  })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  if (!isAdmin(req)) return unauthorized()
  const { action } = await ctx.params
  const b = (await req.json().catch(() => ({}))) as J

  try {
    switch (action) {
      case 'preview': {
        const template = str(b.template, 80)
        if (!isTemplateName(template)) return bad('template is required (a name from content/emails/)')
        const offer = b.offer ? getOffer(slug(b.offer)) : null
        if (b.offer && !offer) return bad('unknown offer')
        const email = str(b.email, 320) || 'reader@example.com'
        const vars = buildVars({ email, name: str(b.name, 80) || 'Reader', offer })
        const r = await renderEmail(template, vars)
        return NextResponse.json({ ok: true, subject: r.subject, preheader: r.preheader, text: r.text, html: r.html, unresolved: unresolvedTokens(`${r.subject}\n${r.text}`) })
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
          tags: Array.isArray(b.tags) ? b.tags.map((t) => slug(t)).filter(Boolean) : [],
          sendWelcome: b.sendWelcome !== false,
        })
        return NextResponse.json(r, { status: r.ok ? 200 : 400 })
      }

      case 'import': {
        const offer = getOffer(slug(b.offer))
        if (!offer) return bad('unknown offer')
        const rows = Array.isArray(b.rows) ? (b.rows as J[]) : []
        if (!rows.length) return bad('rows is required: [{ email, name? }]')
        if (rows.length > 500) return bad('at most 500 rows per call')
        const source = slug(b.source, 'import', 40)
        const tags = Array.isArray(b.tags) ? b.tags.map((t) => slug(t)).filter(Boolean) : []
        const out = { total: rows.length, new_contacts: 0, existing_contacts: 0, new_signups: 0, invalid: 0, blocked: 0, invalid_rows: [] as string[] }
        for (const row of rows) {
          const email = str(row.email, 320)
          if (!looksLikeEmail(email)) {
            out.invalid++
            if (out.invalid_rows.length < 20) out.invalid_rows.push(email || '(empty)')
            continue
          }
          const r = await handleSignup({ offer: offer.slug, email, name: str(row.name, 120), source, tags, sendWelcome: false, consentText: str(b.consent_text, 2000) || `import:${source}` })
          if (!r.ok) {
            out.invalid++
            continue
          }
          if (r.isNewContact) out.new_contacts++
          else out.existing_contacts++
          if (r.isNewSignup) out.new_signups++
          if (r.welcome?.status === 'refused') out.blocked++
        }
        return NextResponse.json({ ok: true, ...out })
      }

      case 'broadcast': {
        const template = str(b.template, 80)
        const campaign = slug(b.campaign, '', 60)
        const offer = getOffer(slug(b.offer))
        const tag = slug(b.tag, '', 40)
        const dry = b.dry !== false
        const limit = Math.min(Math.max(Number(b.limit) || 50, 1), 200)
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
          return NextResponse.json({ ok: true, dry: true, campaign, template, offer: offer.slug, tag: tag || null, remaining: targets.length, already_in_campaign: already.size, sample })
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
        return NextResponse.json({ ok: true, dry: false, campaign, processed: done, remaining: targets.length - done, tally, detail })
      }

      case 'release': {
        const r = await dispatch({ limit: Math.min(Math.max(Number(b.limit) || 100, 1), 300) })
        return NextResponse.json({ ok: true, ...r })
      }

      case 'suppress': {
        const email = normalizeEmail(str(b.email, 320))
        if (!looksLikeEmail(email)) return bad('email is required')
        const r = await suppress({ email, reason: str(b.reason, 500) || 'suppressed by admin', source: 'manual' })
        return NextResponse.json({ ok: true, ...r, now: await getSuppression(email) })
      }

      case 'offers':
        return NextResponse.json({ ok: true, offers: offerList() })

      default:
        return bad('unknown action', 404)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[admin/${action}]`, message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}
