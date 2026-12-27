// Every environment read goes through here, lazily. Nothing in this project
// reads process.env at module load, so `next build` needs no secrets and a
// missing value fails at the moment it is needed, with its name in the error.

export function env(name: string): string | undefined {
  const v = process.env[name]
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  return t ? t : undefined
}

export function requireEnv(name: string): string {
  const v = env(name)
  if (!v) throw new Error(`${name} is not set. See .env.example.`)
  return v
}

/** True only when SEND_LIVE is exactly "true". Anything else is the safe default. */
export function isLive(): boolean {
  return env('SEND_LIVE') === 'true'
}

/** Addresses that may receive mail while the gate is closed. */
export function testRecipients(): Set<string> {
  return new Set(
    (env('TEST_RECIPIENTS') ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
}

export function isTestRecipient(email: string): boolean {
  return testRecipients().has(email.trim().toLowerCase())
}
