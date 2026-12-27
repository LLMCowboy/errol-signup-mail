import { site } from '@/config/site'
import { ownerConfigured } from '@/lib/os/auth'

export const dynamic = 'force-dynamic'

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams
  const configured = ownerConfigured()
  return (
    <main className="wrap">
      <div className="card login-card">
        <p className="mark">{site.name()}</p>
        <h1>Sign in</h1>
        {!configured && (
          <p className="error">
            OWNER_PASSWORD is not set on the server yet. Add it in Vercel (and SESSION_SECRET or ADMIN_SECRET), redeploy, then come back.
          </p>
        )}
        {error === '1' && <p className="error">That password did not match.</p>}
        {error === '2' && <p className="error">Sign-in is not configured on the server (no session secret).</p>}
        <form method="post" action="/api/auth/login">
          <input type="hidden" name="next" value={next && next.startsWith('/os') ? next : '/os'} />
          <label htmlFor="password">Password</label>
          <input type="password" id="password" name="password" required autoComplete="current-password" autoFocus />
          <button type="submit">Open the OS</button>
        </form>
        <p className="muted" style={{ marginTop: 16 }}>
          The public pages, unsubscribe links and the sign-up forms do not need this. Only the back office does.
        </p>
      </div>
    </main>
  )
}
