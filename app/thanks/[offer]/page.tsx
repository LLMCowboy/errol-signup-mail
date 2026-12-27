import { notFound } from 'next/navigation'
import { getOffer } from '@/config/offers'
import { site } from '@/config/site'

export const dynamic = 'force-dynamic'

export default async function Thanks({
  params,
  searchParams,
}: {
  params: Promise<{ offer: string }>
  searchParams: Promise<{ s?: string }>
}) {
  const { offer: slug } = await params
  const { s } = await searchParams
  const offer = getOffer(slug)
  if (!offer) notFound()

  // s = the welcome's status, so the page never promises an email that was not sent.
  const sent = s === 'sent' || s === 'duplicate'
  return (
    <main className="wrap">
      <div className="card">
        <p className="mark">{site.name()}</p>
        <h1>{sent ? 'Check your inbox.' : 'You are on the list.'}</h1>
        {sent ? (
          <p>{offer.thanks}</p>
        ) : (
          <p>
            Your sign-up is recorded. The email with the details follows shortly. If a day passes and nothing
            arrives, write to {site.contact() ? <a href={`mailto:${site.contact()}`}>{site.contact()}</a> : 'me on Instagram'}.
          </p>
        )}
        <p className="muted">Nothing else will be sent beyond what the sign-up page said.</p>
      </div>
    </main>
  )
}
