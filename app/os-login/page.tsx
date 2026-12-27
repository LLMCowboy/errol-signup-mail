// Rewrite target for an unauthenticated /os request (see middleware.ts). The
// visitor's address bar still says /os; this is what it shows.
import { LoginForm } from '@/app/os/login-form'

export const dynamic = 'force-dynamic'

export default async function OsLogin({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams
  return <LoginForm next={next} error={error} />
}
