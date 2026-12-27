// Inbound webhook signature verification for Resend, which signs with Svix
// (the "Standard Webhooks" scheme). Eight lines of node:crypto instead of a
// dependency that would run on every inbound request.
//
// Scheme:
//   signed_content = `${id}.${timestamp}.${raw_body}`
//   expected       = base64(HMAC_SHA256(base64decode(secret_without_prefix), signed_content))
//   header         = "v1,<sig> v1,<other sig>"   (space separated, rotation-friendly)
//
// The raw body must be the exact bytes Resend sent. Never re-serialize parsed
// JSON before verifying.
import crypto from 'node:crypto'
import { timingSafeEq } from '@/lib/util'

export type VerifyOutcome =
  | { ok: true; verified: true }
  | { ok: true; verified: false; reason: 'no_secret_configured' }
  | { ok: false; reason: string }

const TOLERANCE_SECONDS = 300

export function webhookHeaders(h: Headers) {
  return {
    id: h.get('svix-id') ?? h.get('webhook-id'),
    timestamp: h.get('svix-timestamp') ?? h.get('webhook-timestamp'),
    signature: h.get('svix-signature') ?? h.get('webhook-signature'),
  }
}

/**
 * `{ ok: true, verified: false }` means "we could not check", never "this is
 * fine". Callers fail closed on it. A receiver that accepts unsigned bounce
 * events lets anyone add any address to the do-not-send list.
 */
export function verifySvix(args: { secret: string | undefined; rawBody: string; headers: Headers; now?: number }): VerifyOutcome {
  const { secret, rawBody, headers } = args
  if (!secret) return { ok: true, verified: false, reason: 'no_secret_configured' }

  const { id, timestamp, signature } = webhookHeaders(headers)
  if (!id || !timestamp || !signature) return { ok: false, reason: 'missing signature headers' }

  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) return { ok: false, reason: 'malformed timestamp' }
  const nowSec = Math.floor((args.now ?? Date.now()) / 1000)
  if (Math.abs(nowSec - ts) > TOLERANCE_SECONDS) return { ok: false, reason: `timestamp outside ${TOLERANCE_SECONDS}s tolerance` }

  const raw = secret.startsWith('whsec_') ? secret.slice(6) : secret
  let key: Buffer
  try {
    key = Buffer.from(raw, 'base64')
    if (!key.length) return { ok: false, reason: 'empty signing key' }
  } catch {
    return { ok: false, reason: 'signing key is not valid base64' }
  }

  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64')

  for (const part of signature.split(' ')) {
    const [version, sig] = part.split(',')
    if (version !== 'v1' || !sig) continue
    if (timingSafeEq(sig, expected)) return { ok: true, verified: true }
  }
  return { ok: false, reason: 'no signature matched' }
}
