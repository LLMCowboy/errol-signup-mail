import Link from 'next/link'
import { site } from '@/config/site'
import { dbConfigured } from '@/lib/db'
import { env, isLive } from '@/lib/env'
import { isOwner } from '@/lib/os/auth'
import { LoginForm } from '@/app/os/login-form'

export const dynamic = 'force-dynamic'

const NEEDED = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY', 'MAIL_FROM', 'MAIL_REPLY_TO', 'POSTAL_ADDRESS', 'UNSUB_SECRET', 'ADMIN_SECRET', 'CRON_SECRET']

export default async function OsLayout({ children }: { children: React.ReactNode }) {
  if (!(await isOwner())) return <LoginForm />
  const live = isLive()
  if (!dbConfigured()) {
    const missing = NEEDED.filter((k) => !env(k))
    return (
      <main className="wrap">
        <div className="card">
          <p className="mark">{site.name()}</p>
          <h1>Almost there.</h1>
          <p>The sign-in worked. The OS needs its database before it can show anything.</p>
          <p className="muted">Create a free Supabase project, run <code>supabase/schema.sql</code> in its SQL editor, then add these to Vercel and redeploy:</p>
          <ul className="muted">{missing.map((k) => <li key={k}><code>{k}</code></li>)}</ul>
          <p className="muted">Step 3 and step 5 of the quickstart walk through it. Your Claude can do it with you: "read CLAUDE.md and finish the setup".</p>
        </div>
      </main>
    )
  }
  return (
    <div className="os">
      <aside className="side">
        <p className="mark">{site.name()}</p>
        <nav>
          <Link href="/os">Dashboard</Link>
          <Link href="/os/contacts">Contacts</Link>
          <Link href="/os/email">Email</Link>
          <Link href="/os/metrics">Metrics</Link>
          <Link href="/os/help">Help</Link>
        </nav>
        <div className="foot">
          <p className="muted" style={{ marginBottom: 10 }}>
            Sending: <span className={`pill ${live ? 'ok' : 'warn'}`}>{live ? 'live' : 'test only'}</span>
          </p>
          <form method="post" action="/api/auth/logout">
            <button type="submit" className="ghost small">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  )
}
