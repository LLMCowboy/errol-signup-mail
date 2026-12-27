// The sign-up form for one offer. Plain HTML form, posts to /api/subscribe,
// works with JavaScript off and inside Instagram's in-app browser.
import { notFound } from 'next/navigation'
import { getOffer } from '@/config/offers'
import { site } from '@/config/site'

export const dynamic = 'force-dynamic'

const ERRORS: Record<string, string> = {
  email: 'That email address does not look right. Check it and try again.',
  rate: 'Too many sign-ups from this connection in a short time. Try again in a few minutes.',
  server: 'Something went wrong on my end. Try again in a minute, or send me a message on Instagram.',
}

export default async function Join({
  params,
  searchParams,
}: {
  params: Promise<{ offer: string }>
  searchParams: Promise<{ error?: string; email?: string; name?: string }>
}) {
  const { offer: slug } = await params
  const sp = await searchParams
  const offer = getOffer(slug)
  if (!offer) notFound()

  const error = sp.error ? ERRORS[sp.error] ?? ERRORS.server : null
  const paragraphs = offer.blurb.split(/\n\s*\n/)

  return (
    <main className="wrap">
      <div className="card">
        <p className="mark">{site.name()}</p>
        <h1>{offer.headline}</h1>
        {paragraphs.map((p, i) => (
          <p key={i} className={i === 0 ? undefined : 'muted'}>
            {p}
          </p>
        ))}

        <form method="post" action="/api/subscribe" autoComplete="on">
          <input type="hidden" name="offer" value={offer.slug} />
          {/* Honeypot: hidden from people, filled by bots. Any value here is dropped silently. */}
          <div className="hp" aria-hidden="true">
            <label htmlFor="website">Website</label>
            <input type="text" id="website" name="website" tabIndex={-1} autoComplete="off" />
          </div>

          {offer.fields.includes('name') && (
            <>
              <label htmlFor="name">Your name</label>
              <input type="text" id="name" name="name" maxLength={80} autoComplete="name" defaultValue={sp.name ?? ''} />
            </>
          )}

          <label htmlFor="email">Email</label>
          <input type="email" id="email" name="email" required maxLength={320} autoComplete="email" inputMode="email" defaultValue={sp.email ?? ''} />

          {offer.fields.includes('note') && (
            <>
              <label htmlFor="note">{offer.noteLabel ?? 'Anything you want me to know'}</label>
              <textarea id="note" name="note" maxLength={4000} placeholder={offer.notePlaceholder ?? ''} />
            </>
          )}

          {error && <p className="error" role="alert" style={{ marginTop: 16 }}>{error}</p>}

          <button type="submit">{offer.buttonText}</button>
          <p className="muted" style={{ marginTop: 14 }}>{site.promise}</p>
        </form>
      </div>
    </main>
  )
}
