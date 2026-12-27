// The only module that talks to Resend. Plain fetch; no SDK.
//
// Facts this code relies on (resend.com/docs, checked December 2026):
//   - POST /emails sends one email. `scheduled_at` (ISO 8601) schedules it up
//     to 30 days out. POST /emails/{id}/cancel cancels a scheduled one.
//   - The Idempotency-Key header makes a repeated request safe for 24 hours.
//   - The account limit is 10 requests a second; a 429 is retried once after a
//     pause. A 409 means the same idempotent request is still in flight.
//   - List-Unsubscribe headers give Gmail and Yahoo their own unsubscribe
//     button, which they require of bulk senders. A button press beats a
//     spam report.
import { requireEnv } from '@/lib/env'
import { sleep } from '@/lib/util'

const API = 'https://api.resend.com'

export type ResendSendArgs = {
  from: string
  to: string
  subject: string
  html: string
  text: string
  replyTo?: string | null
  unsubscribeUrl: string
  scheduledAt?: string | null
  idempotencyKey: string
  tags?: Record<string, string>
}

const TAG_RE = /[^a-zA-Z0-9_-]+/g

function headers(extra: Record<string, string> = {}) {
  return { Authorization: `Bearer ${requireEnv('RESEND_API_KEY')}`, 'Content-Type': 'application/json', ...extra }
}

export async function resendSend(a: ResendSendArgs, retried = false): Promise<{ id: string }> {
  const tags = a.tags
    ? Object.entries(a.tags)
        .filter(([, v]) => v)
        .map(([name, value]) => ({ name: name.replace(TAG_RE, '_').slice(0, 256), value: value.replace(TAG_RE, '_').slice(0, 256) }))
    : undefined
  const res = await fetch(`${API}/emails`, {
    method: 'POST',
    headers: headers({ 'Idempotency-Key': a.idempotencyKey.slice(0, 256) }),
    body: JSON.stringify({
      from: a.from,
      to: [a.to],
      subject: a.subject,
      html: a.html,
      text: a.text,
      ...(a.replyTo ? { reply_to: a.replyTo } : {}),
      ...(a.scheduledAt ? { scheduled_at: a.scheduledAt } : {}),
      ...(tags && tags.length ? { tags } : {}),
      headers: {
        'List-Unsubscribe': `<${a.unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    }),
  })
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string }
  if ((res.status === 429 || res.status === 409) && !retried) {
    await sleep(1500)
    return resendSend(a, true)
  }
  if (!res.ok) throw new Error(`resend ${res.status}: ${body.message ?? JSON.stringify(body).slice(0, 200)}`)
  if (!body.id) throw new Error('resend: response had no id')
  return { id: body.id }
}

/** Cancel a scheduled email. False when Resend would not (already sent, unknown id). */
export async function resendCancel(id: string): Promise<boolean> {
  const res = await fetch(`${API}/emails/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: headers() })
  return res.ok
}

export type ResendDomain = { id: string; name: string; status: string; region?: string }

/** Needs an API key with full access; a sending-only key gets a 401 here and that is fine. */
export async function resendDomains(): Promise<ResendDomain[] | null> {
  const res = await fetch(`${API}/domains`, { headers: headers() })
  if (!res.ok) return null
  const body = (await res.json().catch(() => ({}))) as { data?: ResendDomain[] }
  return body.data ?? []
}
