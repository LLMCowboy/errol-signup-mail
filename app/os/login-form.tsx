// The sign-in card. Shown at /os (and any /os/... path) whenever there is no
// owner session; the URL does not change. Posts to /api/auth/login, which
// sets the cookie and sends the browser back to `next`.
import { site } from '@/config/site'
import { ownerConfigured } from '@/lib/os/auth'

export function LoginForm({ next = '/os', error }: { next?: string; error?: string }) {
  const configured = ownerConfigured()
  const target = next && next.startsWith('/os') ? next : '/os'
  return (
    <main className="wrap">
      <div className="card login-card">
        <p className="mark">{site.name()}</p>
        <h1>The OS</h1>
        <p className="muted">Your back office: contacts, email, metrics.</p>
        {!configured && (
          <p className="error">OWNER_PASSWORD is not set on the server yet. Add it in Vercel (and SESSION_SECRET or ADMIN_SECRET), redeploy, then come back.</p>
        )}
        {error === '1' && <p className="error">That password did not match.</p>}
        {error === '2' && <p className="error">Sign-in is not configured on the server (no session secret).</p>}
        <form method="post" action="/api/auth/login">
          <input type="hidden" name="next" value={target} />
          <label htmlFor="password">Password</label>
          <input type="password" id="password" name="password" required autoComplete="current-password" autoFocus />
          <button type="submit">Sign in</button>
        </form>
        <p className="muted" style={{ marginTop: 16 }}>The public sign-up pages and unsubscribe links do not need this. Only you do.</p>
      </div>
    </main>
  )
}
