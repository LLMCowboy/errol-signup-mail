import Link from 'next/link'
import { notFound } from 'next/navigation'
import { db } from '@/lib/db'
import { listTemplates } from '@/lib/email/template'
import { getContact } from '@/lib/os/contacts'
import { addNoteAction, deleteNoteAction, enrollOneAction, sendNowAction, suppressAction, unsuppressAction, updateContactAction } from '@/app/os/actions'
import { Notice, Pill, fmtWhen } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

export default async function Contact({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params
  const sp = await searchParams
  const d = await getContact(id)
  if (!d) notFound()
  const [templates, sequences] = await Promise.all([
    listTemplates().catch(() => []),
    db().from('sequences').select('key,name,status').in('status', ['draft', 'active', 'paused']).order('name').then((r) => (r.data ?? []) as Array<{ key: string; name: string; status: string }>),
  ])
  const c = d.contact
  const sup = d.suppression
  const inSequences = new Set(d.enrollments.map((e) => e.sequences?.key))

  return (
    <>
      <div className="topbar">
        <h1>{c.name || c.email}</h1>
        <div className="actions">
          {sup ? <Pill status="suppressed" label={sup.source === 'unsubscribe_link' ? 'unsubscribed' : sup.source === 'manual' ? 'suppressed by you' : sup.source.replace('resend_', '')} /> : <Pill status="active" label="can receive mail" />}
          <Link className="btn ghost small" href="/os/contacts">All contacts</Link>
        </div>
      </div>
      <Notice sp={sp} />

      <div className="grid2">
        <div>
          <div className="panel">
            <h2>Details</h2>
            <div className="kv">
              <div className="k">Email</div><div className="wrapcell">{c.email}</div>
              <div className="k">Added</div><div>{fmtWhen(c.created_at)} <span className="muted">via {c.source ?? 'unknown'}</span></div>
              {sup && <><div className="k">Suppressed</div><div className="wrapcell">{fmtWhen(sup.created_at)} · {sup.reason}</div></>}
            </div>
            <form action={updateContactAction}>
              <input type="hidden" name="id" value={c.id} />
              <label htmlFor="name">Name</label>
              <input type="text" id="name" name="name" defaultValue={c.name ?? ''} style={{ width: '100%' }} />
              <label htmlFor="ig_username">Instagram handle</label>
              <input type="text" id="ig_username" name="ig_username" defaultValue={c.ig_username ?? ''} style={{ width: '100%' }} />
              <label htmlFor="tags">Tags (comma separated)</label>
              <input type="text" id="tags" name="tags" defaultValue={(c.tags ?? []).join(', ')} style={{ width: '100%' }} />
              <label htmlFor="about">About</label>
              <textarea id="about" name="about" defaultValue={c.about ?? ''} />
              <div className="actions" style={{ marginTop: 10 }}><button type="submit">Save</button></div>
            </form>
          </div>

          <div className="panel">
            <h2>Actions</h2>
            <h3>Send a template now</h3>
            <form action={sendNowAction} className="inline">
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="email" value={c.email} />
              <input type="hidden" name="name" value={c.name ?? ''} />
              <div style={{ minWidth: 240 }}>
                <label htmlFor="template">Template</label>
                <select id="template" name="template" required defaultValue="">
                  <option value="" disabled>choose</option>
                  {templates.map((t) => <option key={t.key} value={t.key}>{t.key}</option>)}
                </select>
              </div>
              <button type="submit" disabled={!!sup}>Send</button>
            </form>
            <h3>Enrol in a sequence</h3>
            {sequences.length === 0 ? (
              <p className="muted">No sequences yet. Make one under Email.</p>
            ) : (
              <form action={enrollOneAction} className="inline">
                <input type="hidden" name="id" value={c.id} />
                <div style={{ minWidth: 240 }}>
                  <label htmlFor="sequence">Sequence</label>
                  <select id="sequence" name="sequence" required defaultValue="">
                    <option value="" disabled>choose</option>
                    {sequences.map((q) => <option key={q.key} value={q.key} disabled={inSequences.has(q.key)}>{q.name} ({q.status}){inSequences.has(q.key) ? ' · enrolled' : ''}</option>)}
                  </select>
                </div>
                <button type="submit" disabled={!!sup}>Enrol</button>
              </form>
            )}
            <h3>Mail on or off</h3>
            {sup ? (
              <form action={unsuppressAction} className="inline">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="email" value={c.email} />
                {sup.source === 'resend_bounce' || sup.source === 'resend_complaint' ? (
                  <>
                    <input type="hidden" name="force" value="1" />
                    <button type="submit" className="danger">Remove anyway (bounced or complained)</button>
                  </>
                ) : (
                  <button type="submit" className="ghost">Allow mail again</button>
                )}
              </form>
            ) : (
              <form action={suppressAction} className="inline">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="email" value={c.email} />
                <div style={{ minWidth: 240 }}><label htmlFor="reason">Reason</label><input type="text" id="reason" name="reason" placeholder="asked by DM" /></div>
                <button type="submit" className="danger">Stop all mail to this address</button>
              </form>
            )}
          </div>
        </div>

        <div>
          <div className="panel">
            <h2>Notes</h2>
            <form action={addNoteAction}>
              <input type="hidden" name="id" value={c.id} />
              <textarea name="body" placeholder="What happened, what they said, what to do next." required />
              <div className="actions" style={{ marginTop: 8 }}><button type="submit" className="ghost">Add note</button></div>
            </form>
            <ul className="timeline" style={{ marginTop: 12 }}>
              {d.notes.map((n) => (
                <li key={n.id}>
                  <span className="when">{fmtWhen(n.created_at)} · {n.author}</span>
                  <span style={{ whiteSpace: 'pre-wrap' }}>{n.body}</span>
                  <form action={deleteNoteAction} style={{ display: 'inline', marginLeft: 8 }}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="note_id" value={n.id} />
                    <button type="submit" className="ghost small">delete</button>
                  </form>
                </li>
              ))}
              {d.notes.length === 0 && <li className="muted">No notes yet.</li>}
            </ul>
          </div>

          <div className="panel">
            <h2>Timeline</h2>
            <h3>Sign-ups</h3>
            <ul className="timeline">
              {d.signups.map((s) => (
                <li key={s.id}><span className="when">{fmtWhen(s.created_at)}</span>{s.offer} <span className="muted">via {s.source}</span>{s.note ? <div className="muted" style={{ whiteSpace: 'pre-wrap' }}>{s.note}</div> : null}{(s.tags ?? []).map((t) => <span className="tag" key={t}>{t}</span>)}</li>
              ))}
              {d.signups.length === 0 && <li className="muted">None.</li>}
            </ul>
            <h3>Sequences</h3>
            <ul className="timeline">
              {d.enrollments.map((e) => (
                <li key={e.id}><span className="when">{fmtWhen(e.started_at)}</span>{e.sequences ? <Link href={`/os/email/sequences/${e.sequences.key}`}>{e.sequences.name}</Link> : 'sequence'} <Pill status={e.status} />{e.stopped_reason ? <span className="muted"> · {e.stopped_reason}</span> : null}</li>
              ))}
              {d.enrollments.length === 0 && <li className="muted">Not enrolled in any.</li>}
            </ul>
            <h3>Emails</h3>
            <ul className="timeline">
              {d.sends.map((x) => (
                <li key={x.id}>
                  <span className="when">{fmtWhen(x.sent_at ?? x.created_at)}</span>
                  <Pill status={x.status} /> {x.delivery_status && x.delivery_status !== 'sent' ? <Pill status={x.delivery_status} /> : null}{x.opened_at ? <Pill status="delivered" label="opened" /> : null}{x.clicked_at ? <Pill status="delivered" label="clicked" /> : null}
                  <div>{x.subject ?? x.template} <span className="muted">· {x.kind}{x.campaign ? ` · ${x.campaign}` : ''}{x.due_at && x.status !== 'sent' ? ` · due ${fmtWhen(x.due_at)}` : ''}</span></div>
                  {x.error ? <div className="muted">{x.error}</div> : null}
                </li>
              ))}
              {d.sends.length === 0 && <li className="muted">Nothing sent yet.</li>}
            </ul>
          </div>
        </div>
      </div>

    </>
  )
}
