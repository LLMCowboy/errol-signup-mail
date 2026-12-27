import Link from 'next/link'
import { offerList } from '@/config/offers'
import { site } from '@/config/site'

export const dynamic = 'force-dynamic'

export default function Help() {
  const offers = offerList()
  return (
    <>
      <div className="topbar"><h1>Help</h1></div>
      <div className="grid2">
        <div className="panel">
          <h2>What lives where</h2>
          <ul className="timeline">
            <li><strong><Link href="/os">Dashboard</Link></strong>: the week in numbers, latest sign-ups, anything that failed.</li>
            <li><strong><Link href="/os/contacts">Contacts</Link></strong>: everyone who gave you an email. Search, tags, notes, their whole timeline, mail on or off. Import a CSV.</li>
            <li><strong><Link href="/os/email">Email</Link></strong>: sequences (multi-step, day delays, enrol by offer, tag or email), templates (edit the words, preview, send yourself a test), broadcast results.</li>
            <li><strong><Link href="/os/metrics">Metrics</Link></strong>: followers, subscribers, list size, by day. Type them in, or let the connectors pull them.</li>
          </ul>
          <h3>The public side</h3>
          <p className="muted">{offers.map((o) => <span key={o.slug}><a href={`${site.url()}/join/${o.slug}`} target="_blank" rel="noreferrer">/join/{o.slug}</a> </span>)}: the pages your Linktree points at. Each sends its welcome the moment someone submits.</p>
        </div>
        <div className="panel">
          <h2>Working with your Claude</h2>
          <p>Everything on these pages can also be done by your Claude from the project folder. It reads <code>CLAUDE.md</code> and the files in <code>docs/</code> and uses the same functions this screen uses, so the two never disagree.</p>
          <p className="muted">Things to say to it: "log today's Instagram followers: 104,200" · "who signed up this week?" · "make a three-step welcome sequence for new followers and show me the copy" · "enrol everyone tagged never-received in reengage" · "send me a test of book-club-welcome" · "import data/list.csv as book club sign-ups tagged never-received" · "what is the open rate on the last broadcast?"</p>
          <h3>Rules the app keeps for you</h3>
          <ul className="muted" style={{ paddingLeft: 18 }}>
            <li>Until SEND_LIVE is true, mail reaches only your test addresses; everything else is held, not lost.</li>
            <li>One ledger row per intended email, so nothing is ever sent twice.</li>
            <li>Unsubscribes, bounces and complaints stop all future mail to that address on their own.</li>
            <li>The footer with your postal address and the unsubscribe link is added to every email automatically.</li>
          </ul>
        </div>
      </div>
    </>
  )
}
