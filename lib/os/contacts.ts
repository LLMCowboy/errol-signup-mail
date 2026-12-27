// Contacts as a small CRM: search, detail with a full timeline, tags, notes,
// manual add and CSV import. Everything the OS pages and the admin API need.
import { db, must, type ContactNoteRow, type ContactRow, type EnrollmentRow, type SendRow, type SignupRow } from '@/lib/db'
import { handleSignup } from '@/lib/signup'
import { getSuppression, type Suppression } from '@/lib/suppression'
import { firstName, looksLikeEmail, normalizeEmail, slug } from '@/lib/util'
import { cleanName } from '@/lib/email/vars'

export type ContactListItem = ContactRow & { suppressed: string | null; offers: string[] }

export type ContactDetail = {
  contact: ContactRow
  suppression: Suppression | null
  signups: SignupRow[]
  sends: SendRow[]
  notes: ContactNoteRow[]
  enrollments: Array<EnrollmentRow & { sequences: { key: string; name: string } | null }>
}

const SAFE_Q = /[^a-z0-9 @._+-]/gi

export async function listContacts(opts: { q?: string; tag?: string; limit?: number; offset?: number } = {}): Promise<{ items: ContactListItem[]; total: number }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500)
  const offset = Math.max(opts.offset ?? 0, 0)
  let q = db().from('contacts').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(offset, offset + limit - 1)
  const needle = (opts.q ?? '').replace(SAFE_Q, '').trim()
  if (needle) q = q.or(`email.ilike.%${needle}%,name.ilike.%${needle}%,ig_username.ilike.%${needle}%`)
  const tag = slug(opts.tag)
  if (tag) q = q.contains('tags', [tag])
  const r = await q
  if (r.error) throw new Error(`contacts read: ${r.error.message}`)
  const rows = (r.data ?? []) as ContactRow[]
  const ids = rows.map((c) => c.id)
  const emails = rows.map((c) => c.email)

  const offersBy = new Map<string, string[]>()
  const suppressedBy = new Map<string, string>()
  if (ids.length) {
    const s = must(await db().from('signups').select('contact_id,offer').in('contact_id', ids), 'signups read') as Array<{ contact_id: string; offer: string }>
    for (const x of s) offersBy.set(x.contact_id, [...(offersBy.get(x.contact_id) ?? []), x.offer])
    const sup = must(await db().from('suppressions').select('email,source').in('email', emails), 'suppressions read') as Array<{ email: string; source: string }>
    for (const x of sup) suppressedBy.set(x.email.toLowerCase(), x.source)
  }
  return {
    total: r.count ?? rows.length,
    items: rows.map((c) => ({ ...c, offers: offersBy.get(c.id) ?? [], suppressed: suppressedBy.get(c.email.toLowerCase()) ?? null })),
  }
}

export async function getContact(id: string): Promise<ContactDetail | null> {
  const c = await db().from('contacts').select('*').eq('id', id).maybeSingle()
  if (c.error) throw new Error(`contacts read: ${c.error.message}`)
  const contact = (c.data as ContactRow | null) ?? null
  if (!contact) return null
  const [signups, sends, notes, enrollments, suppression] = await Promise.all([
    db().from('signups').select('*').eq('contact_id', id).order('created_at', { ascending: false }),
    db().from('sends').select('*').eq('email', contact.email).order('created_at', { ascending: false }).limit(100),
    db().from('contact_notes').select('*').eq('contact_id', id).order('created_at', { ascending: false }),
    db().from('enrollments').select('*, sequences(key,name)').eq('contact_id', id).order('started_at', { ascending: false }),
    getSuppression(contact.email),
  ])
  return {
    contact,
    suppression,
    signups: must(signups, 'signups read') as SignupRow[],
    sends: must(sends, 'sends read') as SendRow[],
    notes: must(notes, 'notes read') as ContactNoteRow[],
    enrollments: must(enrollments, 'enrollments read') as ContactDetail['enrollments'],
  }
}

export async function findContactByEmail(emailIn: string): Promise<ContactRow | null> {
  const r = await db().from('contacts').select('*').eq('email', normalizeEmail(emailIn)).maybeSingle()
  if (r.error) throw new Error(`contacts read: ${r.error.message}`)
  return (r.data as ContactRow | null) ?? null
}

export async function createContact(i: { email: string; name?: string | null; tags?: string[]; source?: string; about?: string | null; ig_username?: string | null }): Promise<{ contact: ContactRow; created: boolean }> {
  const email = normalizeEmail(i.email)
  if (!looksLikeEmail(email)) throw new Error('that email address does not look right')
  const existing = await findContactByEmail(email)
  const name = cleanName(i.name)
  const tags = (i.tags ?? []).map((t) => slug(t)).filter(Boolean)
  if (existing) {
    const patch: Record<string, unknown> = {}
    if (name && !existing.name) {
      patch.name = name
      patch.first_name = firstName(name)
    }
    if (tags.length) patch.tags = Array.from(new Set([...(existing.tags ?? []), ...tags]))
    if (i.about && !existing.about) patch.about = i.about.slice(0, 4000)
    if (i.ig_username && !existing.ig_username) patch.ig_username = i.ig_username.replace(/^@/, '')
    if (Object.keys(patch).length) await db().from('contacts').update(patch).eq('id', existing.id)
    return { contact: { ...existing, ...(patch as Partial<ContactRow>) }, created: false }
  }
  const row = must(
    await db()
      .from('contacts')
      .insert({ email, name: name || null, first_name: firstName(name) || null, source: i.source ?? 'manual', tags, about: i.about?.slice(0, 4000) || null, ig_username: i.ig_username?.replace(/^@/, '') || null })
      .select('*')
      .single(),
    'contacts insert',
  ) as ContactRow
  return { contact: row, created: true }
}

export async function updateContact(id: string, patch: { name?: string | null; ig_username?: string | null; about?: string | null; tags?: string[] }): Promise<void> {
  const p: Record<string, unknown> = {}
  if (patch.name !== undefined) {
    const name = cleanName(patch.name)
    p.name = name || null
    p.first_name = firstName(name) || null
  }
  if (patch.ig_username !== undefined) p.ig_username = (patch.ig_username ?? '').replace(/^@/, '').trim().slice(0, 120) || null
  if (patch.about !== undefined) p.about = (patch.about ?? '').trim().slice(0, 4000) || null
  if (patch.tags !== undefined) p.tags = Array.from(new Set(patch.tags.map((t) => slug(t)).filter(Boolean)))
  if (!Object.keys(p).length) return
  const r = await db().from('contacts').update(p).eq('id', id)
  if (r.error) throw new Error(`contacts update: ${r.error.message}`)
}

export async function addTag(id: string, tag: string): Promise<void> {
  const t = slug(tag)
  if (!t) return
  const c = must(await db().from('contacts').select('tags').eq('id', id).single(), 'contacts read') as { tags: string[] }
  await updateContact(id, { tags: [...(c.tags ?? []), t] })
}

export async function removeTag(id: string, tag: string): Promise<void> {
  const t = slug(tag)
  const c = must(await db().from('contacts').select('tags').eq('id', id).single(), 'contacts read') as { tags: string[] }
  await updateContact(id, { tags: (c.tags ?? []).filter((x) => x !== t) })
}

export async function addNote(contactId: string, body: string, author = 'owner'): Promise<ContactNoteRow> {
  const text = body.trim().slice(0, 8000)
  if (!text) throw new Error('an empty note was not saved')
  return must(await db().from('contact_notes').insert({ contact_id: contactId, body: text, author }).select('*').single(), 'notes insert') as ContactNoteRow
}

export async function deleteNote(id: string): Promise<void> {
  const r = await db().from('contact_notes').delete().eq('id', id)
  if (r.error) throw new Error(`notes delete: ${r.error.message}`)
}

/** Every tag in use, most used first. */
export async function allTags(): Promise<Array<{ tag: string; n: number }>> {
  const c = must(await db().from('contacts').select('tags'), 'contacts read') as Array<{ tags: string[] | null }>
  const s = must(await db().from('signups').select('tags'), 'signups read') as Array<{ tags: string[] | null }>
  const counts = new Map<string, number>()
  for (const row of [...c, ...s]) for (const t of row.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts.entries()].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag))
}

export type ImportResult = { total: number; created: number; existing: number; signups: number; invalid: number; invalid_rows: string[] }

/** Rows in; nothing sent. With an offer each row becomes a sign-up too (no welcome). */
export async function importContacts(rows: Array<{ email: string; name?: string }>, opts: { offer?: string | null; tag?: string | null; source: string }): Promise<ImportResult> {
  const out: ImportResult = { total: rows.length, created: 0, existing: 0, signups: 0, invalid: 0, invalid_rows: [] }
  const tags = opts.tag ? [slug(opts.tag)] : []
  for (const row of rows) {
    const email = (row.email ?? '').trim()
    if (!looksLikeEmail(email)) {
      out.invalid++
      if (out.invalid_rows.length < 20) out.invalid_rows.push(email || '(empty)')
      continue
    }
    if (opts.offer) {
      const r = await handleSignup({ offer: opts.offer, email, name: row.name ?? '', source: opts.source, tags, sendWelcome: false, consentText: `import:${opts.source}` })
      if (!r.ok) {
        out.invalid++
        continue
      }
      if (r.isNewContact) out.created++
      else out.existing++
      if (r.isNewSignup) out.signups++
      if (tags.length && r.contactId) for (const t of tags) await addTag(r.contactId, t)
    } else {
      const r = await createContact({ email, name: row.name ?? '', tags, source: opts.source })
      if (r.created) out.created++
      else out.existing++
    }
  }
  return out
}

/** Minimal RFC 4180 for the import page: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.some((x) => x.trim() !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((x) => x.trim() !== '')) rows.push(row)
  return rows
}

/** Header-aware: finds the email column and a name (or first/last) column. */
export function rowsFromCsv(text: string): Array<{ email: string; name: string }> {
  const rows = parseCsv(text)
  if (rows.length < 2) return []
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const col = (names: string[]) => header.findIndex((h) => names.some((n) => h === n || h.includes(n)))
  const iEmail = col(['email', 'e-mail'])
  if (iEmail === -1) return []
  const iName = header.findIndex((h) => (h === 'name' || h.includes('full name')) && !h.includes('first') && !h.includes('last'))
  const iFirst = col(['first'])
  const iLast = col(['last', 'surname'])
  const out: Array<{ email: string; name: string }> = []
  for (const r of rows.slice(1)) {
    const email = (r[iEmail] ?? '').trim()
    if (!email) continue
    let name = iName !== -1 ? (r[iName] ?? '').trim() : ''
    if (!name && (iFirst !== -1 || iLast !== -1)) name = [r[iFirst] ?? '', r[iLast] ?? ''].map((s) => s.trim()).filter(Boolean).join(' ')
    out.push({ email, name })
  }
  return out
}
