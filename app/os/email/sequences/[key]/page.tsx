import Link from 'next/link'
import { notFound } from 'next/navigation'
import { offerList } from '@/config/offers'
import { listTemplates } from '@/lib/email/template'
import { allTags } from '@/lib/os/contacts'
import { getSequence, listEnrollments, stepStats } from '@/lib/os/sequences'
import { addStepAction, enrollAudienceAction, removeStepAction, runDispatcherAction, setSequenceStatusAction, stopEnrollmentAction, updateSequenceAction } from '@/app/os/actions'
import { Notice, Pill, fmtWhen, pct } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

export default async function Sequence({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { key } = await params
  const sp = await searchParams
  const seq = await getSequence(key)
  if (!seq) notFound()
  const [stats, enrollments, templates, tags] = await Promise.all([stepStats(seq.id), listEnrollments(seq.id, 100), listTemplates().catch(() => []), allTags()])
  const offers = offerList()
  const statOf = (n: number) => stats.find((s) => s.step_number === n)
  let cumulative = 0

  return (
    <>
      <div className="topbar">
        <h1>{seq.name} <span className="sub">{seq.key}</span></h1>
        <div className="actions">
          <Pill status={seq.status} />
          <Link className="btn ghost small" href="/os/email">All email</Link>
        </div>
      </div>
      <Notice sp={sp} />

      <div className="grid2">
        <div>
          <div className="panel">
            <h2>Steps</h2>
            {seq.steps.length === 0 ? <p className="muted">No steps yet. Add the first one below. A delay of 0 on step 1 means it goes out the moment someone is enrolled.</p> : null}
            {seq.steps.length > 0 && (
              <table className="data">
                <thead><tr><th>#</th><th>Template</th><th className="num">Delay</th><th className="num">Day</th><th className="num">Sent</th><th className="num">Deliv.</th><th className="num">Opened</th><th className="num">Wait</th><th></th></tr></thead>
                <tbody>
                  {seq.steps.map((s) => {
                    cumulative += Number(s.delay_days)
                    const st = statOf(s.step_number)
                    return (
                      <tr key={s.id}>
                        <td>{s.step_number}</td>
                        <td><Link href={`/os/email/templates/${s.template}`}>{s.template}</Link></td>
                        <td className="num">{Number(s.delay_days)}d</td>
                        <td className="num">{cumulative}</td>
                        <td className="num">{st?.sent ?? 0}</td>
                        <td className="num">{st ? pct(st.delivered, st.sent) : '–'}</td>
                        <td className="num">{st ? pct(st.opened, st.sent) : '–'}</td>
                        <td className="num">{st?.waiting ?? 0}</td>
                        <td>
                          <form action={removeStepAction}>
                            <input type="hidden" name="key" value={seq.key} />
                            <input type="hidden" name="step_number" value={s.step_number} />
                            <button type="submit" className="ghost small">remove</button>
                          </form>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
            <h3>Add a step</h3>
            <form action={addStepAction} className="inline">
              <input type="hidden" name="key" value={seq.key} />
              <div style={{ minWidth: 240 }}>
                <label htmlFor="template">Template</label>
                <select id="template" name="template" required defaultValue="">
                  <option value="" disabled>choose</option>
                  {templates.map((t) => <option key={t.key} value={t.key}>{t.key}</option>)}
                </select>
              </div>
              <div><label htmlFor="delay_days">Days after the previous step</label><input type="number" id="delay_days" name="delay_days" min={0} max={365} step={1} defaultValue={seq.steps.length ? 3 : 0} /></div>
              <button type="submit" className="ghost">Add step</button>
            </form>
            <p className="muted" style={{ marginTop: 10 }}>Removing a step renumbers the rest. People already enrolled keep the plan they were enrolled with.</p>
          </div>

          <div className="panel">
            <h2>Enrol people</h2>
            <p className="muted">Pick an offer, a tag, or paste emails (one per line). Opted-out and bounced addresses are left out; so is anyone already in this sequence. Step 1 with no delay is sent at once.</p>
            <form action={enrollAudienceAction}>
              <input type="hidden" name="key" value={seq.key} />
              <div className="grid2">
                <div>
                  <label htmlFor="offer">Everyone signed up for</label>
                  <select id="offer" name="offer" defaultValue="">
                    <option value="">–</option>
                    {offers.map((o) => <option key={o.slug} value={o.slug}>{o.title}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="tag">with tag</label>
                  <input list="tags" id="tag" name="tag" placeholder="optional" style={{ width: '100%' }} />
                  <datalist id="tags">{tags.map((t) => <option key={t.tag} value={t.tag} />)}</datalist>
                </div>
              </div>
              <label htmlFor="emails">or these emails</label>
              <textarea id="emails" name="emails" placeholder="one per line" />
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="confirm" value="yes" style={{ width: 'auto' }} /> I have checked the count (submit once without this to see it)</label>
              <div className="actions" style={{ marginTop: 10 }}><button type="submit">Enrol</button></div>
            </form>
          </div>
        </div>

        <div>
          <div className="panel">
            <h2>Settings</h2>
            <form action={updateSequenceAction}>
              <input type="hidden" name="key" value={seq.key} />
              <label htmlFor="name">Name</label>
              <input type="text" id="name" name="name" defaultValue={seq.name} style={{ width: '100%' }} />
              <label htmlFor="description">What it is for</label>
              <textarea id="description" name="description" defaultValue={seq.description ?? ''} />
              <div className="actions" style={{ marginTop: 10 }}><button type="submit" className="ghost">Save</button></div>
            </form>
            <h3>Status</h3>
            <div className="actions">
              {(['active', 'paused', 'draft', 'archived'] as const).filter((s) => s !== seq.status).map((s) => (
                <form action={setSequenceStatusAction} key={s}>
                  <input type="hidden" name="key" value={seq.key} />
                  <input type="hidden" name="status" value={s} />
                  <button type="submit" className={s === 'active' ? '' : 'ghost'}>{s === 'active' ? 'Activate' : s === 'paused' ? 'Pause' : s === 'draft' ? 'Back to draft' : 'Archive'}</button>
                </form>
              ))}
              <form action={runDispatcherAction}><input type="hidden" name="back" value={`/os/email/sequences/${seq.key}`} /><button type="submit" className="ghost">Run the dispatcher now</button></form>
            </div>
            <p className="muted" style={{ marginTop: 10 }}>Paused: nothing goes out, nothing is lost; due steps wait. Active: due steps go on the daily run or when you run the dispatcher.</p>
          </div>

          <div className="panel">
            <h2>Enrolled <span className="sub">{enrollments.length}{enrollments.length === 100 ? '+' : ''}</span></h2>
            {enrollments.length === 0 ? <p className="muted">Nobody yet.</p> : (
              <table className="data">
                <thead><tr><th>Person</th><th>Status</th><th>Since</th><th></th></tr></thead>
                <tbody>
                  {enrollments.map((e) => (
                    <tr key={e.id}>
                      <td className="wrapcell"><Link href={`/os/contacts/${e.contact_id}`}>{e.contacts?.name || e.contacts?.email || e.contact_id}</Link></td>
                      <td><Pill status={e.status} />{e.stopped_reason ? <div className="muted">{e.stopped_reason}</div> : null}</td>
                      <td>{fmtWhen(e.started_at, false)}</td>
                      <td>{e.status === 'active' && (
                        <form action={stopEnrollmentAction}>
                          <input type="hidden" name="key" value={seq.key} />
                          <input type="hidden" name="enrollment_id" value={e.id} />
                          <button type="submit" className="ghost small">stop</button>
                        </form>
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
