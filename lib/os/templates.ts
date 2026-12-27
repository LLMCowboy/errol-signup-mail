// Templates in the database: what the OS edits and what Claude edits through
// the admin API. Files in content/emails/ seed the table once and stay as the
// fallback for keys that were never saved here.
import { db, must, type TemplateRow } from '@/lib/db'
import { isTemplateName, listFileTemplates, loadFileTemplate } from '@/lib/email/template'

export async function getDbTemplate(key: string): Promise<TemplateRow | null> {
  const r = await db().from('templates').select('*').eq('key', key).maybeSingle()
  if (r.error) throw new Error(`templates read: ${r.error.message}`)
  return (r.data as TemplateRow | null) ?? null
}

export async function upsertTemplate(t: { key: string; subject: string; preheader?: string | null; body_md: string; by?: string }): Promise<TemplateRow> {
  if (!isTemplateName(t.key)) throw new Error('template key: lowercase letters, digits and dashes only')
  if (!t.subject.trim()) throw new Error('subject is required')
  if (!t.body_md.trim()) throw new Error('body is required')
  return must(
    await db()
      .from('templates')
      .upsert({ key: t.key, subject: t.subject.trim(), preheader: (t.preheader ?? '').trim() || null, body_md: t.body_md, updated_by: t.by ?? 'owner' }, { onConflict: 'key' })
      .select('*')
      .single(),
    'templates upsert',
  ) as TemplateRow
}

export async function deleteDbTemplate(key: string): Promise<void> {
  const r = await db().from('templates').delete().eq('key', key)
  if (r.error) throw new Error(`templates delete: ${r.error.message}`)
}

/** Copy every file template into the table where the key is missing. Never overwrites an edited row. */
export async function seedTemplatesFromFiles(by = 'system'): Promise<{ seeded: string[]; kept: string[] }> {
  const seeded: string[] = []
  const kept: string[] = []
  for (const key of listFileTemplates()) {
    const f = loadFileTemplate(key)
    if (!f) continue
    const ins = await db()
      .from('templates')
      .upsert({ key, subject: f.meta.subject ?? key, preheader: f.meta.preheader ?? null, body_md: f.body.trim(), updated_by: by }, { onConflict: 'key', ignoreDuplicates: true })
      .select('key')
    if (ins.error) throw new Error(`templates seed: ${ins.error.message}`)
    if (ins.data && ins.data.length) seeded.push(key)
    else kept.push(key)
  }
  return { seeded, kept }
}
