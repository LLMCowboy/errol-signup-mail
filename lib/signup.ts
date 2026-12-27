// A sign-up, from any door (the form, ManyChat, an import that asks for a
// welcome): record the person, record the interest, send the welcome now,
// line up the follow-ups.
import { getOffer, type Offer } from '@/config/offers'
import { db, must, type ContactRow, type SignupRow } from '@/lib/db'
import { sendTemplate, type SendOutcome } from '@/lib/email/send'
import { buildVars, cleanName } from '@/lib/email/vars'
import { getSuppression, liftSuppression } from '@/lib/suppression'
import { firstName, looksLikeEmail, normalizeEmail } from '@/lib/util'

export type SignupInput = {
  offer: string
  email: string
  name?: string | null
  note?: string | null
  /** form | manychat | import | admin */
  source: string
  igUsername?: string | null
  consentText?: string | null
  ipHash?: string | null
  tags?: string[]
  /** False for imports that should not trigger a welcome. */
  sendWelcome?: boolean
}

export type SignupOutcome = {
  ok: boolean
  error?: string
  /** 429-worthy. */
  rateLimited?: boolean
  contactId?: string
  signupId?: string
  isNewContact?: boolean
  isNewSignup?: boolean
  welcome?: SendOutcome | null
  followUps?: SendOutcome[]
}

const WELCOME_MIN_GAP_MS = 10 * 60 * 1000
const MAX_SIGNUPS_PER_IP_10MIN = 8

export async function handleSignup(i: SignupInput): Promise<SignupOutcome> {
  const offer = getOffer(i.offer)
  if (!offer) return { ok: false, error: 'unknown offer' }
  const email = normalizeEmail(i.email)
  if (!looksLikeEmail(email)) return { ok: false, error: 'that email address does not look right' }

  // ---- a soft brake on bots --------------------------------------------
  if (i.ipHash) {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    const r = await db().from('signups').select('id', { count: 'exact', head: true }).eq('ip_hash', i.ipHash).gte('updated_at', since)
    if (!r.error && (r.count ?? 0) >= MAX_SIGNUPS_PER_IP_10MIN) {
      return { ok: false, rateLimited: true, error: 'too many sign-ups from this connection; try again in a few minutes' }
    }
  }

  // ---- a fresh sign-up is a fresh opt-in; a bounce is not ours to undo -----
  let blocked: string | null = null
  const sup = await getSuppression(email)
  if (sup) {
    if (sup.source === 'unsubscribe_link' || sup.source === 'manual') await liftSuppression(email)
    else blocked = `address previously ${sup.source === 'resend_bounce' ? 'bounced' : 'complained'}; no mail will be sent`
  }

  // ---- the person --------------------------------------------------------
  const name = cleanName(i.name)
  const existing = await db().from('contacts').select('id,email,name,first_name,source,ig_username,created_at').eq('email', email).maybeSingle()
  if (existing.error) throw new Error(`contacts read: ${existing.error.message}`)
  let contact = (existing.data as ContactRow | null) ?? null
  const isNewContact = !contact
  if (!contact) {
    contact = must(
      await db()
        .from('contacts')
        .insert({ email, name: name || null, first_name: firstName(name) || null, source: i.source, ig_username: i.igUsername || null })
        .select('id,email,name,first_name,source,ig_username,created_at')
        .single(),
      'contacts insert',
    ) as ContactRow
  } else if ((name && name !== contact.name) || (i.igUsername && !contact.ig_username)) {
    // A person who types a name later gets it recorded; we never blank one out.
    const patch: Record<string, string> = {}
    if (name) {
      patch.name = name
      patch.first_name = firstName(name)
    }
    if (i.igUsername && !contact.ig_username) patch.ig_username = i.igUsername
    await db().from('contacts').update(patch).eq('id', contact.id)
  }

  // ---- the interest ------------------------------------------------------
  const prior = await db().from('signups').select('id,contact_id,offer,source,note,tags,created_at,times').eq('contact_id', contact.id).eq('offer', offer.slug).maybeSingle()
  if (prior.error) throw new Error(`signups read: ${prior.error.message}`)
  let signup = (prior.data as (SignupRow & { times: number }) | null) ?? null
  const isNewSignup = !signup
  const tags = Array.from(new Set([...(signup?.tags ?? []), ...(i.tags ?? [])]))
  if (!signup) {
    signup = must(
      await db()
        .from('signups')
        .insert({
          contact_id: contact.id,
          offer: offer.slug,
          source: i.source,
          note: i.note?.trim().slice(0, 4000) || null,
          tags,
          consent_text: i.consentText?.slice(0, 2000) || null,
          ip_hash: i.ipHash ?? null,
        })
        .select('id,contact_id,offer,source,note,tags,created_at,times')
        .single(),
      'signups insert',
    ) as SignupRow & { times: number }
  } else {
    const patch: Record<string, unknown> = { times: (signup.times ?? 1) + 1, tags, updated_at: new Date().toISOString() }
    if (i.note?.trim()) patch.note = i.note.trim().slice(0, 4000)
    if (i.ipHash) patch.ip_hash = i.ipHash
    await db().from('signups').update(patch).eq('id', signup.id)
  }

  const base = { ok: true, contactId: contact.id, signupId: signup.id, isNewContact, isNewSignup }
  if (blocked) return { ...base, welcome: { status: 'refused', rowId: null, reason: blocked }, followUps: [] }
  if (i.sendWelcome === false) return { ...base, welcome: null, followUps: [] }

  const vars = buildVars({ email, name: contact.name ?? name, offer })

  // ---- the welcome, now --------------------------------------------------
  // A repeat submit re-sends the welcome ("I never got it"), but not more than
  // once every ten minutes, and each attempt is its own ledger row.
  const previous = must(
    await db().from('sends').select('id,status,created_at').eq('signup_id', signup.id).eq('kind', 'welcome').order('created_at', { ascending: false }),
    'sends read',
  ) as Array<{ id: string; status: string; created_at: string }>
  let welcome: SendOutcome
  const last = previous[0]
  if (last && Date.now() - new Date(last.created_at).getTime() < WELCOME_MIN_GAP_MS && last.status !== 'failed') {
    welcome = { status: 'duplicate', rowId: last.id, reason: 'welcome already sent in the last ten minutes' }
  } else {
    welcome = await sendTemplate({
      to: email,
      template: offer.welcome,
      kind: 'welcome',
      idempotencyKey: `welcome/${signup.id}/${previous.length}`,
      vars,
      contactId: contact.id,
      signupId: signup.id,
      offer: offer.slug,
    })
  }

  // ---- the follow-ups, lined up -----------------------------------------
  const followUps: SendOutcome[] = []
  for (const fu of offer.followUps) {
    const due = followUpDue(offer, fu, new Date(signup.created_at))
    if (!due || due.getTime() <= Date.now()) continue
    followUps.push(
      await sendTemplate({
        to: email,
        template: fu.template,
        kind: 'follow_up',
        idempotencyKey: `followup/${signup.id}/${fu.template}`,
        vars,
        contactId: contact.id,
        signupId: signup.id,
        offer: offer.slug,
        scheduledAt: due,
      }),
    )
  }

  return { ...base, welcome, followUps }
}

/** When a follow-up should go, or null when it cannot be computed. Times are 15:00 UTC, a reasonable morning in the Americas. */
export function followUpDue(offer: Offer, fu: Offer['followUps'][number], signedUpAt: Date): Date | null {
  if (typeof fu.afterDays === 'number') {
    const d = new Date(signedUpAt.getTime() + fu.afterDays * 86_400_000)
    return d
  }
  if (typeof fu.daysBefore === 'number' && offer.startsOn) {
    const start = new Date(`${offer.startsOn}T15:00:00Z`)
    if (Number.isNaN(start.getTime())) return null
    return new Date(start.getTime() - fu.daysBefore * 86_400_000)
  }
  return null
}
