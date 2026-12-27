// Site-wide settings. Values that are secrets or differ per deployment come
// from the environment (see .env.example); the look lives here.
import { env } from '@/lib/env'

export const site = {
  /** Shown as the wordmark on pages and at the top of every email. */
  name: () => env('SITE_NAME') ?? 'Errol Khrysaphoules',

  /** Public base URL, no trailing slash. */
  url: () => {
    const explicit = env('SITE_URL')
    if (explicit) return explicit.replace(/\/+$/, '')
    const vercel = env('VERCEL_PROJECT_PRODUCTION_URL') ?? env('VERCEL_URL')
    if (vercel) return `https://${vercel}`
    return 'http://localhost:3000'
  },

  host: () => {
    try {
      return new URL(site.url()).host
    } catch {
      return site.url()
    }
  },

  from: () => env('MAIL_FROM'),
  replyTo: () => env('MAIL_REPLY_TO'),
  postalAddress: () => env('POSTAL_ADDRESS') ?? '',

  /** One accent colour, used sparingly: links in email, the button on the form. */
  accent: '#C9A86A',

  /** The line under every form. Keep it honest: it is the consent text. */
  promise: 'One email now, so you have everything in writing. Nothing else unless it says so above. Unsubscribe in one click, any time.',

  /** Where people can write if an unsubscribe link fails. Falls back to the reply-to address. */
  contact: () => env('CONTACT_EMAIL') ?? env('MAIL_REPLY_TO') ?? '',
}
