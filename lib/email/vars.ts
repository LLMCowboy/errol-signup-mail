// The tokens an email can use, assembled in one place so a test send and a
// real send render identically.
//
//   {{greeting}}        "Hey Jane," or "Hey," when no name was given
//   {{first_name}}      "Jane" or empty
//   {{name}}            the name as typed, cleaned
//   {{email}}
//   {{offer_title}}     e.g. The Esoteric Book Club
//   {{starts_on}}       e.g. Friday, January 15, 2027 (when the offer has a date)
//   {{starts_on_iso}}   2027-01-15
//   {{site_name}} {{site_url}} {{site_host}}
//   {{sender_name}}     the display name in MAIL_FROM
//   {{reply_to}}
//   {{postal_address}}
//   {{unsubscribe_url}}
//   plus every key in the offer's `vars` (book_link, meeting_link, ...)
import { site } from '@/config/site'
import type { Offer } from '@/config/offers'
import { unsubLink } from '@/lib/email/unsubscribe'
import { firstName, longDate } from '@/lib/util'

/** Names come from strangers. Keep letters, spaces and ordinary punctuation; drop anything that could read as markup. */
export function cleanName(v: string | null | undefined): string {
  return (v ?? '')
    .replace(/[<>{}\\\[\]`|]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

export function senderName(): string {
  const from = site.from() ?? ''
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<[^>]+>\s*$/)
  return (m ? m[1] : '').trim() || site.name()
}

export function buildVars(i: { email: string; name?: string | null; offer?: Offer | null; extra?: Record<string, string> }): Record<string, string> {
  const name = cleanName(i.name)
  const first = firstName(name)
  const v: Record<string, string> = {
    email: i.email,
    name,
    first_name: first,
    greeting: first ? `Hey ${first},` : 'Hey,',
    site_name: site.name(),
    site_url: site.url(),
    site_host: site.host(),
    sender_name: senderName(),
    reply_to: site.replyTo() ?? '',
    postal_address: site.postalAddress(),
    unsubscribe_url: unsubLink(i.email),
  }
  if (i.offer) {
    v.offer_title = i.offer.title
    v.offer_slug = i.offer.slug
    v.starts_on = longDate(i.offer.startsOn)
    v.starts_on_iso = i.offer.startsOn ?? ''
    for (const [k, val] of Object.entries(i.offer.vars)) v[k] = val
  }
  if (i.extra) for (const [k, val] of Object.entries(i.extra)) v[k] = val
  return v
}
