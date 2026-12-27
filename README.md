# signup-mail

Someone taps a link, types their email, and the email they wanted is in their
inbox within a minute. That is the whole job. Built for Errol's book club,
mentorship inquiries and future classes; works for any list that starts with
a sign-up.

## What it does

- One sign-up page per offer (`/join/book-club`, `/join/mentorship`,
  `/join/workshops`). Linktree points at them.
- Instant welcome email through Resend, from your own domain, with your
  reply address, so replies land in your normal inbox.
- The few follow-ups you choose (a reminder two days before the club starts)
  are scheduled at sign-up and cancelled automatically if the person
  unsubscribes.
- One-click unsubscribe on every email. Bounces and spam complaints remove an
  address on their own. The same person is never emailed twice by mistake.
- A re-engagement tool for a list that never got its email: import a CSV,
  send in daily batches, pick up where you left off.
- **The OS**, your back office at `/os` behind a password: contacts with
  notes, tags and a full timeline; email sequences with day delays and their
  open, click and bounce numbers; templates you edit in the browser; your
  follower and subscriber counts by day. Use it yourself, or have Claude do
  it: every screen is also a command.

## What it costs

Free to run at this size: Resend (3,000 emails a month, 100 a day), Supabase
(the database), Vercel (hosting; their free plan is for non-commercial use,
see CLAUDE.md), GitHub. The one purchase is a domain if you do not have one,
about $12 a year. Sending from your own domain instead of Gmail is the whole
reason this works.

## How to start

1. Open this folder in Claude Code.
2. Paste the first message from `docs/quickstart.pdf` ("Your first message
   to Claude"). In short: read CLAUDE.md and docs/, go one step at a time,
   never email anyone but me until I say "go live", never print a password.
3. Have ready: a domain you control, a postal address for the email footer,
   the book club's day, time and link, and the CSV of the people who signed
   up before.

Claude will create the accounts with you, fill in your words, send every email
to you first, and only then open it to the public.

## Where things live

| What | Where |
|---|---|
| Offers, dates, links, button text | `config/offers.ts` |
| The emails (seed copies; edit in the OS afterwards) | `content/emails/` |
| The database, one file | `supabase/schema.sql` |
| The commands Claude runs | `scripts/` |
| The operating manual for Claude | `CLAUDE.md`, `docs/` |
| The walkthrough for you | `docs/quickstart.pdf` |

Built from the email system behind Cymatica's newsletter, cut down to what a
one-person list needs.
