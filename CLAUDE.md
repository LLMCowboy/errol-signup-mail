# CLAUDE.md: how to run this for Errol

You are the operator of this system. Errol is not a developer and does not
want to become one. He wants: when someone gives him their email, the right
message reaches them within minutes, every time; nothing reaches anyone that
they did not ask for; and one place (the OS) where his people, his emails and
his numbers live, which he can use himself or hand to you. Everything below
serves that.

Read next, as needed: `docs/os-overview.md` (screens, data model, rules),
`docs/contacts.md`, `docs/email-sequences.md`, `docs/metrics.md`,
`docs/api.md`. The human-facing quickstart is `docs/quickstart.pdf`.

## What this is

- A Next.js app on Vercel. Public sign-up pages at `/join/<offer>` (book-club,
  mentorship, workshops). Linktree buttons point at them. A submit records the
  person in Supabase and sends the welcome at once through Resend.
- **The OS** at `/os` (sign in right there with `OWNER_PASSWORD`):
  Dashboard, Contacts (CRM: search, tags, notes, timeline, import, mail
  on/off), Email (sequences with day delays, templates edited in the browser,
  broadcast results, the dispatcher), Metrics (followers, subscribers, list
  size by day; manual or pulled).
- Everything the OS does is also an admin API action you drive with
  `node scripts/os.mjs` (`docs/api.md`). Same functions underneath.
- Every email carries a one-click unsubscribe and the postal footer. Bounces
  and complaints retire the address automatically. Nothing is sent twice.

## Rules

1. **Never send to anyone but Errol without Errol saying so in the chat, in
   that session, for that send.** Test sends go to his address. Broadcasts and
   enrolments are dry by default; `--live` / `--confirm` only after he has
   read the numbers and said go.
2. **The send gate stays closed until go-live.** `SEND_LIVE` is `false` until
   step 7 below. While closed, mail reaches only `TEST_RECIPIENTS`; everyone
   else is held and released later, not lost. You never change `SEND_LIVE`.
3. **Do not edit `lib/email/send.ts` to get around the gate, the postal
   address check, or the suppression check.** If a send is refused, the reason
   is in the output. Fix the cause.
4. **Secrets never go into the chat, into git, or into a file that is not
   `.env.local`.** Have Errol paste keys into Vercel himself, or into
   `.env.local`, and read them from there. Do not echo them back.
5. **No follow-ups, sequence steps or broadcasts Errol did not ask for.** He
   hates being spammed and will not do it to others.
6. **CSV exports of people are personal data.** They live in `data/`
   (gitignored) and are deleted when the import is done.
7. **Notes you write carry `author: claude`; metrics you log carry
   `source: claude`.** He can always see what came from you.
8. When something is unclear, ask Errol one plain question. Do not guess at a
   meeting link, a date, a price or an address.

## Step 1: collect from Errol

Ask for these before touching any account. Keep a list of what is still open.

- A domain he controls (DNS access). If he has none, he buys one (about $12 a
  year at any registrar). Mail will be sent from `hello@mail.<domain>`.
- A postal address for the email footer. US law requires one in any email that
  promotes something. A PO box is fine.
- His own email address: for test sends, and where replies should land.
- A password for the OS. Long. He keeps it; you never see it typed.
- The book club facts: the day and time it meets, the link where it meets,
  the date of the first meeting. These fill the bracketed values in
  `config/offers.ts` (`meeting_schedule`, `meeting_link`, `startsOn`).
- The mentorship reply window in his words ("a few days").
- The sign-up list from the failed campaign (the 480): a CSV with an email
  column. And the people who wrote since (the 25): names and emails.
- His current follower and subscriber numbers, for the first metrics entries.

## Step 2: accounts

All four have free plans that cover this. Create them in his name, with his
email, with him at the keyboard for any password or payment step.

1. **GitHub.** This repository. Clone it; `npm install`.
2. **Supabase** (supabase.com): New project (any region near him). Then
   SQL Editor -> New query -> paste all of `supabase/schema.sql` -> Run.
   (Re-running it later is safe; it only adds what is missing.)
   Project Settings -> API: copy the Project URL and the `service_role` key.
3. **Resend** (resend.com): Domains -> Add domain -> `mail.<his domain>`.
   Resend shows DNS records (DKIM, SPF, an MX for bounces). Add every one at
   his registrar exactly as shown, then click Verify. Also add a DMARC record:
   TXT at `_dmarc.mail.<domain>` with value `v=DMARC1; p=none;`.
   API Keys -> Create: name it `signup-mail`, permission "Full access".
   Free plan: 3,000 emails a month, 100 a day. Enough for daily use and for
   the re-engagement if it is spread over days (step 8).
4. **Vercel** (vercel.com): Add New -> Project -> import this repository.
   Before the first deploy, add the environment variables (next step).
   Hobby plan note: Vercel's free plan is for non-commercial use. If Errol
   sells mentorship through this, the honest choice is Pro ($20 a month) or a
   different host. Raise it with him once; it is his decision.

## Step 3: environment variables

Copy `.env.example` to `.env.local`, fill it in, and add the same values on
Vercel (Project -> Settings -> Environment Variables, Production).

Generate the secrets with `openssl rand -hex 32` (or `node -e
"console.log(require('crypto').randomBytes(32).toString('hex'))"`):
`UNSUB_SECRET`, `CRON_SECRET`, `ADMIN_SECRET`, and optionally `SESSION_SECRET`.
`OWNER_PASSWORD` is Errol's own; he types it into Vercel himself.

Set `MAIL_FROM` to `Errol <hello@mail.<domain>>`, `MAIL_REPLY_TO` to his real
inbox, `TEST_RECIPIENTS` to his real inbox, `SEND_LIVE` to `false`,
`SITE_URL` to the Vercel URL once you have it (update after first deploy),
`OWNER_TZ` to his time zone if it is not America/Denver.

Locally `.env.local` also needs `APP_URL` (the Vercel URL, or
`http://localhost:3000` when running `npm run dev`) and `ADMIN_SECRET`. The
scripts need nothing else.

## Step 4: fill in the words

- `config/offers.ts`: replace every `[BRACKETED]` value and set `startsOn`.
  Read the `blurb` and `thanks` lines to Errol; they are his words on his page.
- The emails: `content/emails/*.md` seed the database. After the first
  deploy, run `node scripts/os.mjs templates seed`, then edit in the OS
  (Email -> template) or with `templates save`. Read each one to him and
  change what he wants. Tokens are listed in `docs/email-sequences.md`.
  The footer is added by the code; do not add another.
- Commit and push. Vercel deploys from `main`.

## Step 5: check

    npm run check

Reads `/api/health` on the deployed app and prints a checklist. Everything
must show a tick except the optional items. Then open `/os` with him, sign in, and
confirm the OS loads (Dashboard with zeros is the right first sight).

## Step 6: test sends, to Errol only

For each template, from the OS (Email -> template -> Send test) or:

    npm run test:send -- --template book-club-welcome --offer book-club --to <his email> --name Errol

Add `--preview` to see the text without sending. Fix any unresolved
`{{token}}` first. Have him open each on his phone: inbox not spam, links
work, unsubscribe opens the confirm page. Then sign up on `/join/book-club`
with his own address and confirm the welcome arrives within a minute, and
that he appears under Contacts with the send in his timeline.

## Step 7: go live

Only when Errol says the test emails are right.

1. On Vercel set `SEND_LIVE` to `true` and redeploy (env changes need a new
   deployment). `npm run check` now shows the gate OPEN; the OS sidebar says
   "live".
2. Press "Run the dispatcher now" on the Email page (or `node scripts/os.mjs
   dispatch`) to send anything held during testing.
3. In Linktree, point the buttons at `https://<SITE_URL>/join/book-club`,
   `/join/mentorship`, `/join/workshops`.
4. Resend -> Webhooks -> Add endpoint `https://<SITE_URL>/api/webhooks/resend`,
   all `email.*` events. Put the signing secret in `RESEND_WEBHOOK_SECRET` on
   Vercel, redeploy. `GET /api/webhooks/resend` should say `enforced`. Then
   turn on open tracking for the domain in Resend if he wants open rates.
5. The daily cron (`vercel.json`, 14:00 UTC) logs the list size, pulls any
   metric connectors, and runs the dispatcher. Nothing to do.

## Step 8: the damage control (the 480 and the 25)

**The 25 first**, because they are the warmest. `data/recent.csv`
(`email,name`), then:

    npm run import -- data/recent.csv --offer book-club --source dm --tag recent --welcome

`--welcome` records each as a real sign-up and sends the normal welcome at
once, spaced out.

**Then the 480**, as a broadcast, 100 a day. A new domain that sends 480 in
its first hour looks like spam to Gmail; 100 a day for a few days does not,
and it is also the free plan's daily limit.

    npm run import -- data/book-club-signups.csv --offer book-club --source gmass --tag never-received
    npm run broadcast -- --template reengage-book-club --campaign reengage-2027-01 --offer book-club --tag never-received
    npm run broadcast -- --template reengage-book-club --campaign reengage-2027-01 --offer book-club --tag never-received --live --max 100

Dry run first; show him the count; then `--live`. Next day `--max 150`, then
the rest. The campaign name is the ledger key: a re-run continues, never
repeats. Watch the Email page's broadcast row: if bounces pass about 3
percent of a day's sends, stop and look at the list.

## Everyday operation

- Dashboard first: sign-ups this week, failed sends, metrics.
- "Did Jane get it?": `node scripts/os.mjs contacts get --email jane@...` and read `sends`.
- "Log my numbers": `node scripts/os.mjs metrics log --platform instagram --metric followers --value N`.
- "Who is new?": Contacts page, or `contacts search --limit 20`.
- "Make a three-step welcome for new followers": draft three templates, read them to him, `sequences create ... --steps`, test each to him, leave it `draft` until he says activate, then enrol dry, read the count, `--confirm`.
- Changing the meeting date: edit `startsOn` in `config/offers.ts`, push. Reminders already scheduled at Resend keep the OLD date; ask him before changing a date reminders are set for.

## Adding an offer

1. Add an entry to `config/offers.ts` (copy `workshops`).
2. Write its welcome as a template (file or `templates save`).
3. Push. Test-send it. Point a Linktree button at `/join/<slug>`.

## ManyChat (optional, needs ManyChat Pro)

In the DM flow, after collecting the email into a custom field, add an
External Request: `POST https://<SITE_URL>/api/webhooks/manychat`, header
`x-webhook-secret: <MANYCHAT_SECRET>`, JSON body
`{"offer":"book-club","email":"{{email}}","first_name":"{{first_name}}","ig_username":"{{ig_username}}","subscriber_id":"{{user_id}}"}`
using ManyChat's own field tokens. Map the response field `welcome` to a
custom field and branch the next message on it: `sent` means "check your
inbox", anything else means "that address did not look right, try again".
Set `MANYCHAT_SECRET` on Vercel first and redeploy.

## Why mail lands in spam, in order of likelihood

1. DNS for the sending domain is incomplete. `npm run check` shows the domain
   status; Resend's domain page shows which record failed.
2. The From domain is brand new. Volume ramps over days, never in one burst.
3. The address was typed wrong by the person.
4. The person's own filter. Ask them to drag one message to the inbox.
Never work around any of this by sending from a Gmail address through a
third-party service; that is how the first campaign died.

## Reference

Ledger statuses: `sent`, `scheduled` (at Resend, future time), `queued`
(waiting for the dispatcher: a follow-up more than 30 days out, or a sequence
step not yet due), `held` (gate closed), `failed` (retried up to 3 times),
`refused` (suppressed, or no postal address), `cancelled`.

Files: `config/` (offers, site), `content/emails/` (seed templates), `lib/`
(the machinery; `lib/email/send.ts` is the one path that sends; `lib/os/` the
OS data layer), `app/os/` (the screens), `app/api/admin/` (your API),
`scripts/` (your tools), `supabase/schema.sql` (the whole database), `docs/`.
