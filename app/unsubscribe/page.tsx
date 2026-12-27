// Step one of the unsubscribe flow: the confirmation screen.
//
// Two steps by design. A GET that unsubscribed on sight would fire on every
// link-scanning proxy that touches the mail, silently removing people who
// never clicked anything.
import { site } from '@/config/site'
import { verifyUnsubToken } from '@/lib/email/unsubscribe'
import { looksLikeEmail } from '@/lib/util'

export const dynamic = 'force-dynamic'

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="wrap">
      <div className="card">
        <p className="mark">{site.name()}</p>
        {children}
      </div>
    </main>
  )
}

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ e?: string; t?: string; done?: string; error?: string }> }) {
  const { e = '', t = '', done, error } = await searchParams
  const contact = site.contact()
  const help = contact ? <a href={`mailto:${contact}`}>{contact}</a> : <span>me on Instagram</span>

  if (done) {
    return (
      <Shell>
        <h1>Unsubscribed.</h1>
        <p>No more email will be sent to that address. Replies to anything you write me are not affected.</p>
        <p className="muted">If this was a mistake, sign up again any time and you are back in.</p>
      </Shell>
    )
  }

  if (error === '2') {
    return (
      <Shell>
        <h1>That did not take.</h1>
        <p>Something failed while recording your request. Write to {help} and I will remove you by hand.</p>
      </Shell>
    )
  }

  const email = e.trim()
  const valid = looksLikeEmail(email) && verifyUnsubToken(email, t)

  if (!valid || error) {
    return (
      <Shell>
        <h1>Link not valid.</h1>
        <p>This unsubscribe link is incomplete or was altered. Some mail apps cut long links. Write to {help} and I will take care of it.</p>
      </Shell>
    )
  }

  return (
    <Shell>
      <h1>Unsubscribe</h1>
      <p>Stop sending email to:</p>
      <p>
        <code>{email}</code>
      </p>
      <form method="post" action="/api/unsubscribe">
        <input type="hidden" name="e" value={email} />
        <input type="hidden" name="t" value={t} />
        <button type="submit">Confirm unsubscribe</button>
      </form>
    </Shell>
  )
}
