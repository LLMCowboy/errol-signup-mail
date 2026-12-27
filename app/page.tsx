// The root: a short list of the offers. Linktree buttons point at the
// individual /join/<offer> pages, so most people never see this one.
import Link from 'next/link'
import { offerList } from '@/config/offers'
import { site } from '@/config/site'

export default function Home() {
  const offers = offerList()
  return (
    <main className="wrap">
      <div className="card">
        <p className="mark">{site.name()}</p>
        <h1>For the student of the mysteries.</h1>
        <p className="muted">Pick one. The details come to your inbox straight away.</p>
        <ul className="offers">
          {offers.map((o) => (
            <li key={o.slug}>
              <Link href={`/join/${o.slug}`}>{o.title}</Link>
              <p className="muted">{o.blurb.split('\n')[0]}</p>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
