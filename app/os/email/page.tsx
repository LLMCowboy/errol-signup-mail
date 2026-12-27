import Link from 'next/link'
import { db } from '@/lib/db'
import { listTemplates } from '@/lib/email/template'
import { isLive } from '@/lib/env'
import { listSequences } from '@/lib/os/sequences'
import { createSequenceAction, newTemplateAction, runDispatcherAction, seedTemplatesAction } from '@/app/os/actions'
import { Notice, Pill, fmtWhen, pct } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

type Campaign = { campaign: string; template: string; planned: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; waiting: number; first_at: string | null; last_at: string | null }

export default async function Email({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams
  const [sequences, templates, campaigns, waiting] = await Promise.all([
    listSequences(),
    listTemplates().catch(() => []),
    db().from('campaign_stats').select('*').order('first_at', { ascending: false }).then((r) => (r.data ?? []) as Campaign[]),
    db().from('sends').select('id', { count: 'exact', head: true }).in('status', ['held', 'queued']).then((r) => r.count ?? 0),
  ])
  const live = isLive()

  return (
    <>
      <div className="topbar">
        <h1>Email</h1>
        <div className="actions">
          <span className="muted">{waiting} waiting</span>
          <form action={runDispatcherAction}><input type="hidden" name="back" value="/os/email" /><button type="submit" className="ghost small">Run the dispatcher now</button></form>
        </div>
      </div>
      <Notice sp={sp} />
      {!live && <div className="notice warn">Sending is in test mode. Sequence steps and broadcasts to anyone but you are held until SEND_LIVE=true.</div>}

      <div className="panel">
        <h2>Sequences</h2>
        <p className="muted">A sequence is a list of templates with day delays. Enrol people by offer, tag or email. Steps go out on the daily run (14:00 UTC) while the sequence is active, or when you press "Run the dispatcher now".</p>
        {sequences.length === 0 ? (
          <p className="muted">None yet.</p>
        ) : (
          <table className="data">
            <thead><tr><th>Sequence</th><th>Status</th><th className="num">Steps</th><th className="num">Enrolled</th><th className="num">Sent</th><th className="num">Delivered</th><th className="num">Opened</th><th className="num">Clicked</th><th className="num">Bounced</th><th className="num">Unsub</th><th className="num">Waiting</th></tr></thead>
            <tbody>
              {sequences.map((q) => (
                <tr key={q.id}>
                  <td><Link href={`/os/email/sequences/${q.key}`}>{q.name}</Link><div className="muted">{q.key}</div></td>
                  <td><Pill status={q.status} /></td>
                  <td className="num">{q.steps}</td>
                  <td className="num">{q.enrolled}<div className="muted">{q.active} active</div></td>
                  <td className="num">{q.sent}</td>
                  <td className="num">{q.delivered}<div className="muted">{pct(q.delivered, q.sent)}</div></td>
                  <td className="num">{q.opened}<div className="muted">{pct(q.opened, q.sent)}</div></td>
                  <td className="num">{q.clicked}</td>
                  <td className="num">{q.bounced}</td>
                  <td className="num">{q.unsubscribed}</td>
                  <td className="num">{q.waiting}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3>New sequence</h3>
        <form action={createSequenceAction} className="inline">
          <div><label htmlFor="key">Key</label><input type="text" id="key" name="key" placeholder="new-follower-welcome" required pattern="[a-z0-9][a-z0-9-]{1,59}" /></div>
          <div><label htmlFor="name">Name</label><input type="text" id="name" name="name" placeholder="New follower welcome" required /></div>
          <div style={{ minWidth: 280 }}><label htmlFor="description">What it is for</label><input type="text" id="description" name="description" /></div>
          <button type="submit">Create</button>
        </form>
      </div>

      <div className="grid2">
        <div className="panel">
          <h2>Templates</h2>
          <p className="muted">Edit here or ask your Claude. "file" means the text still comes from the repository; saving once moves it into the database.</p>
          <table className="data">
            <thead><tr><th>Key</th><th>Subject</th><th>Source</th></tr></thead>
            <tbody>
              {templates.map((t) => (
                <tr key={t.key}>
                  <td><Link href={`/os/email/templates/${t.key}`}>{t.key}</Link></td>
                  <td className="wrapcell">{t.subject}</td>
                  <td><Pill status={t.source === 'db' ? 'active' : 'draft'} label={t.source === 'db' ? `database${t.updated_at ? ` · ${fmtWhen(t.updated_at, false)}` : ''}` : 'file'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="actions" style={{ marginTop: 12 }}>
            <form action={newTemplateAction} className="inline">
              <div><label htmlFor="tkey">New template key</label><input type="text" id="tkey" name="key" placeholder="class-announcement" pattern="[a-z0-9][a-z0-9-]*" required /></div>
              <button type="submit" className="ghost">Open editor</button>
            </form>
            <form action={seedTemplatesAction}><button type="submit" className="ghost">Copy file templates into the database</button></form>
          </div>
        </div>

        <div className="panel">
          <h2>Broadcasts</h2>
          <p className="muted">One-off sends to a list, run from the command line (<code>npm run broadcast</code>) or by your Claude. Each campaign name is a ledger of its own.</p>
          {campaigns.length === 0 ? (
            <p className="muted">None yet.</p>
          ) : (
            <table className="data">
              <thead><tr><th>Campaign</th><th className="num">Sent</th><th className="num">Delivered</th><th className="num">Opened</th><th className="num">Bounced</th><th className="num">Waiting</th></tr></thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={`${c.campaign}/${c.template}`}>
                    <td>{c.campaign}<div className="muted">{c.template} · {fmtWhen(c.first_at, false)}</div></td>
                    <td className="num">{c.sent}</td>
                    <td className="num">{c.delivered}<div className="muted">{pct(c.delivered, c.sent)}</div></td>
                    <td className="num">{c.opened}<div className="muted">{pct(c.opened, c.sent)}</div></td>
                    <td className="num">{c.bounced}</td>
                    <td className="num">{c.waiting}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted" style={{ marginTop: 12 }}>Opens and clicks only appear once the Resend webhook is set up and open tracking is on for the sending domain (Resend, Domains, your domain, Tracking). Apple Mail inflates opens; treat them as a trend, not a count.</p>
        </div>
      </div>
    </>
  )
}
