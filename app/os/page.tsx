import Link from 'next/link'
import { offerList } from '@/config/offers'
import { db, type SendRow } from '@/lib/db'
import { isLive, testRecipients } from '@/lib/env'
import { latestAll } from '@/lib/os/metrics'
import { runDispatcherAction } from '@/app/os/actions'
import { Notice, Pill, Sparkline, fmtDelta, fmtNum, fmtWhen, pct } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()

  const [contacts, contacts7, suppressions, waiting, signups7, sends7, metrics, recentSignups, failures] = await Promise.all([
    db().from('contacts').select('id', { count: 'exact', head: true }).then((r) => r.count ?? 0),
    db().from('contacts').select('id', { count: 'exact', head: true }).gte('created_at', weekAgo).then((r) => r.count ?? 0),
    db().from('suppressions').select('email', { count: 'exact', head: true }).then((r) => r.count ?? 0),
    db().from('sends').select('id', { count: 'exact', head: true }).in('status', ['held', 'queued']).then((r) => r.count ?? 0),
    db().from('signups').select('offer').gte('created_at', weekAgo).then((r) => (r.data ?? []) as Array<{ offer: string }>),
    db().from('sends').select('status,delivery_status,opened_at').gte('created_at', weekAgo).then((r) => (r.data ?? []) as Array<{ status: string; delivery_status: string | null; opened_at: string | null }>),
    latestAll().catch(() => []),
    db()
      .from('signups')
      .select('id,offer,source,created_at,contacts(id,email,name)')
      .order('created_at', { ascending: false })
      .limit(10)
      .then((r) =>
        ((r.data ?? []) as unknown as Array<{ id: string; offer: string; source: string | null; created_at: string; contacts: { id: string; email: string; name: string | null } | { id: string; email: string; name: string | null }[] | null }>).map((s) => ({
          ...s,
          contacts: Array.isArray(s.contacts) ? (s.contacts[0] ?? null) : s.contacts,
        })),
      ),
    db().from('sends').select('*').in('status', ['failed', 'refused']).order('created_at', { ascending: false }).limit(5).then((r) => (r.data ?? []) as SendRow[]),
  ])

  const sent7 = sends7.filter((s) => s.status === 'sent').length
  const delivered7 = sends7.filter((s) => s.delivery_status === 'delivered' || s.opened_at).length
  const bounced7 = sends7.filter((s) => s.delivery_status === 'bounced' || s.delivery_status === 'complained').length
  const perOffer = new Map<string, number>()
  for (const s of signups7) perOffer.set(s.offer, (perOffer.get(s.offer) ?? 0) + 1)
  const offers = offerList()
  const live = isLive()
  const headline = metrics.filter((m) => m.value !== null).slice(0, 4)

  return (
    <>
      <div className="topbar">
        <h1>Dashboard</h1>
        <form action={runDispatcherAction}>
          <input type="hidden" name="back" value="/os" />
          <button type="submit" className="ghost small">Run the dispatcher</button>
        </form>
      </div>
      <Notice sp={sp} />
      {!live && (
        <div className="notice warn">
          Sending is in test mode: email reaches only {[...testRecipients()].join(', ') || 'nobody (TEST_RECIPIENTS is empty)'}. Everything else is held. Set SEND_LIVE=true on Vercel and redeploy to go live, then run the dispatcher to release what is held.
        </div>
      )}

      <div className="cards">
        <div className="stat"><div className="k">Contacts</div><div className="v">{fmtNum(contacts)}</div><div className="d">{fmtNum(contacts7)} new in 7 days · {fmtNum(suppressions)} opted out or bounced</div></div>
        <div className="stat"><div className="k">Sign-ups, 7 days</div><div className="v">{fmtNum(signups7.length)}</div><div className="d">{offers.map((o) => `${o.title.replace('The ', '')} ${perOffer.get(o.slug) ?? 0}`).join(' · ')}</div></div>
        <div className="stat"><div className="k">Emails sent, 7 days</div><div className="v">{fmtNum(sent7)}</div><div className="d">{delivered7 ? `${pct(delivered7, sent7)} delivered` : 'delivery data arrives via webhook'}{bounced7 ? ` · ${bounced7} bounced` : ''}</div></div>
        <div className="stat"><div className="k">Waiting to send</div><div className="v">{fmtNum(waiting)}</div><div className="d">held or queued; the daily run clears what is due</div></div>
      </div>

      {headline.length > 0 && (
        <div className="cards">
          {headline.map((m) => (
            <div className="stat" key={`${m.platform}/${m.metric}`}>
              <div className="k">{m.label}</div>
              <div className="v">{fmtNum(m.value)}</div>
              <div className={`d ${m.delta7 && m.delta7 > 0 ? 'up' : m.delta7 && m.delta7 < 0 ? 'down' : ''}`}>{m.delta7 !== null ? `${fmtDelta(m.delta7)} in 7 days` : m.day ? `as of ${m.day}` : ''}</div>
              <Sparkline values={m.spark} />
            </div>
          ))}
        </div>
      )}

      <div className="grid2">
        <div className="panel">
          <h2>Latest sign-ups</h2>
          {recentSignups.length === 0 ? (
            <p className="muted">None yet. When the Linktree buttons point at /join/… they appear here.</p>
          ) : (
            <table className="data">
              <thead><tr><th>Who</th><th>Offer</th><th>When</th></tr></thead>
              <tbody>
                {recentSignups.map((s) => (
                  <tr key={s.id}>
                    <td className="wrapcell">{s.contacts ? <Link href={`/os/contacts/${s.contacts.id}`}>{s.contacts.name || s.contacts.email}</Link> : '–'}{s.contacts?.name ? <div className="muted">{s.contacts.email}</div> : null}</td>
                    <td>{s.offer}<div className="muted">{s.source}</div></td>
                    <td>{fmtWhen(s.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="panel">
          <h2>Needs a look</h2>
          {failures.length === 0 ? (
            <p className="muted">No failed or refused sends.</p>
          ) : (
            <table className="data">
              <thead><tr><th>Address</th><th>Template</th><th>Why</th></tr></thead>
              <tbody>
                {failures.map((f) => (
                  <tr key={f.id}>
                    <td className="wrapcell">{f.contact_id ? <Link href={`/os/contacts/${f.contact_id}`}>{f.email}</Link> : f.email}<div className="muted">{fmtWhen(f.created_at)}</div></td>
                    <td>{f.template}<div><Pill status={f.status} /></div></td>
                    <td className="wrapcell muted">{f.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3>Where things are</h3>
          <p className="muted">
            Public pages: {offers.map((o) => <span key={o.slug}><code>/join/{o.slug}</code> </span>)}. Templates and sequences under <Link href="/os/email">Email</Link>. Numbers you track under <Link href="/os/metrics">Metrics</Link>. The manual for your Claude is <code>CLAUDE.md</code> in the repository.
          </p>
        </div>
      </div>
    </>
  )
}
