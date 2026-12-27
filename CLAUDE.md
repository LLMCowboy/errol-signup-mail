# CLAUDE.md: how to run this for Errol

You are the operator of this app. Errol is not a developer and does not want to
become one. He wants one thing above all: when someone gives him their email,
the right message reaches them within minutes, every time, and nothing else
reaches them that they did not ask for. Everything below serves that.

## What this is

- A small Next.js app on Vercel. One sign-up page per offer at `/join/<offer>`
  (book-club, mentorship, workshops). Linktree buttons point at those pages.
- On submit it records the person in Supabase and sends the welcome email at
  once through Resend. Follow-ups (there are very few) are handed to Resend
  with a scheduled time, so they go out even if nothing here is running.
- Every email carries a one-click unsubscribe. Bounces and complaints retire
  the address automatically. Nothing is ever sent twice.
- You operate it with the scripts in `scripts/`, which call the deployed app's
  admin API. You never need the database key on this machine.

## Rules

1. **Never send to anyone but Errol without Errol saying so in the chat, in
   that session, for that send.** Test sends go to his address. Broadcasts are
   dry by default; `--live` only after he has read the dry run numbers and
   said go.
2. **The send gate stays closed until go-live.** `SEND_LIVE` is `false` until
   step 7 below. While closed, mail reaches only `TEST_RECIPIENTS`; everyone
   else is held and released later, not lost.
3. **Do not edit `lib/email/send.ts` to get around the gate, the postal
   address check, or the suppression check.** If a send is refused, the reason
   is in the output. Fix the cause.
4. **Secrets never go into the chat, into git, or into a file that is not
   `.env.local`.** Have Errol paste keys into Vercel himself, or into
   `.env.local`, and read them from there. Do not echo them back.
5. **No follow-up sequences beyond what `config/offers.ts` lists.** Errol hates
   being spammed and will not do it to others. Adding a follow-up is his call.
6. **CSV exports of people are personal data.** They live in `data/`
   (gitignored) and are deleted when the import is done.
7. When something is unclear, ask Errol one plain question. Do not guess at a
   meeting link, a date, a price or an address.

## Step 1: collect from Errol

Ask for these before touching any account. Keep a list of what is still open.

- A domain he controls (DNS access). If he has none, he buys one (about $12 a
  year at any registrar). Mail will be sent from `hello@mail.<domain>`.
- A postal address for the email footer. US law requires one in any email that
  promotes something. A PO box is fine.
- His own email address: for test sends, and where replies should land.
- The book club facts: the day and time it meets, the link where it meets,
  the date of the first meeting. These fill the bracketed values in
  `config/offers.ts` (`meeting_schedule`, `meeting_link`, `startsOn`).
- The mentorship reply window in his words ("a few days").
- The sign-up list from the failed campaign (the 480): a CSV with an email
  column. And the people who wrote since (the 25): names and emails.

## Step 2: accounts

All four have free plans that cover this. Create them in his name, with his
email, with him at the keyboard for any password or payment step.

1. **GitHub.** This repository. Clone it; `npm install`.
2. **Supabase** (supabase.com): New project (any region near him). Then
   SQL Editor -> New query -> paste all of `supabase/schema.sql` -> Run.
   Project Settings -> API: copy the Project URL and the `service_role` key.
3. **Resend** (resend.com): Domains -> Add domain -> `mail.<his domain>`.
   Resend shows DNS records (DKIM, SPF, an MX for bounces). Add every one at
   his registrar exactly as shown, then click Verify. Also add a DMARC record:
   TXT at `_dmarc.mail.<domain>` with value `v=DMARC1; p=none;`.
   API Keys -> Create: name it `signup-mail`, permission "Full access"
   (so the health check can read domain status; "Sending access" also works,
   the domain check then just says "not readable").
   Free plan: 3,000 emails a month, 100 a day. That is enough for daily use
   and for the re-engagement if it is spread over days (see step 8).
4. **Vercel** (vercel.com): Add New -> Project -> import this repository.
   Before the first deploy, add the environment variables (next step).
   Hobby plan note: Vercel's free plan is for non-commercial use. If Errol
   sells mentorship through this, the honest choice is Pro ($20 a month) or a
   different host. Raise it with him once; it is his decision.

## Step 3: environment variables

Copy `.env.example` to `.env.local`, fill it in, and add the same values on
Vercel (Project -> Settings -> Environment Variables, Production).

Generate the three secrets with `openssl rand -hex 32` (or `node -e
"console.log(require('crypto').randomBytes(32).toString('hex'))"`):
`UNSUB_SECRET`, `CRON_SECRET`, `ADMIN_SECRET`.

Set `MAIL_FROM` to `Errol <hello@mail.<domain>>`, `MAIL_REPLY_TO` to his real
inbox, `TEST_RECIPIENTS` to his real inbox, `SEND_LIVE` to `false`,
`SITE_URL` to the Vercel URL once you have it (update after first deploy).

Locally `.env.local` also needs `APP_URL` (the Vercel URL, or
`http://localhost:3000` when running `npm run dev`) and `ADMIN_SECRET`. The
scripts need nothing else.

## Step 4: fill in the copy

- `config/offers.ts`: replace every `[BRACKETED]` value and set `startsOn`.
  Read the `blurb` and `thanks` lines to Errol; they are his words on his page.
- `content/emails/*.md`: the emails, in markdown with a `subject` and
  `preheader` at the top. Read each one to him and change what he wants.
  Tokens like `{{greeting}}` are listed at the top of `lib/email/vars.ts`.
  The footer (postal address, why they got this, unsubscribe) is added by the
  code; do not add another.
- Commit and push. Vercel deploys from `main`.

## Step 5: check

```
npm run check
```

Reads `/api/health` on the deployed app and prints a checklist. Everything
must show a tick except the optional items. Common fixes: the domain says
`pending` (DNS not propagated yet, wait, or a record was mistyped), the
database says error (schema not run, or the wrong key), `SITE_URL` still the
example value.

## Step 6: test sends, to Errol only

For each template:

```
npm run test:send -- --template book-club-welcome --offer book-club --to <his email> --name Errol
npm run test:send -- --template book-club-reminder --offer book-club --to <his email> --name Errol
npm run test:send -- --template mentorship-welcome --offer mentorship --to <his email> --name Errol
npm run test:send -- --template workshops-welcome --offer workshops --to <his email> --name Errol
npm run test:send -- --template reengage-book-club --offer book-club --to <his email> --name Errol
```

Add `--preview` to see the text without sending. The output flags any
`{{token}}` that did not resolve; fix those before anything else.

Have him open each on his phone. Three things to check: it arrived in the
inbox (not spam; if spam, DNS is usually incomplete), the links work, the
unsubscribe link opens the confirm page. Then sign up on `/join/book-club`
with his own address and confirm the welcome arrives within a minute.

## Step 7: go live

Only when Errol says the test emails are right.

1. On Vercel set `SEND_LIVE` to `true` and redeploy (env changes need a new
   deployment). `npm run check` now shows the gate OPEN.
2. `npm run stats -- --release` sends anything that was held during testing.
3. In Linktree, point the buttons at `https://<SITE_URL>/join/book-club`,
   `/join/mentorship`, `/join/workshops`.
4. Resend -> Webhooks -> Add endpoint `https://<SITE_URL>/api/webhooks/resend`,
   all `email.*` events. Put the signing secret in `RESEND_WEBHOOK_SECRET` on
   Vercel, redeploy. `GET /api/webhooks/resend` should say `enforced`. From
   now on bounces and complaints retire addresses by themselves.
5. The daily cron (`vercel.json`, 14:00 UTC) runs the dispatcher. Nothing to do.

## Step 8: the damage control (the 480 and the 25)

The 480 gave their emails and got nothing. The 25 wrote in since.

**The 25 first**, because they are the warmest. Put them in a CSV
(`data/recent.csv`, columns `email,name`) and run:

```
npm run import -- data/recent.csv --offer book-club --source dm --tag recent --welcome
```

`--welcome` records each as a real sign-up and sends the normal welcome at
once, spaced out. Without `--welcome` nothing is sent.

**Then the 480**, as a broadcast, spread over days. A new domain that sends
480 emails in its first hour looks like spam to Gmail; 100 a day for a few
days does not, and it is also the free plan's daily limit.

```
npm run import -- data/book-club-signups.csv --offer book-club --source gmass --tag never-received
npm run broadcast -- --template reengage-book-club --campaign reengage-2027-01 --offer book-club --tag never-received
```

The second command is a dry run: it prints how many would get it and a
masked sample. Show Errol. When he says go:

```
npm run broadcast -- --template reengage-book-club --campaign reengage-2027-01 --offer book-club --tag never-received --live --max 100
```

Next day the same command with `--max 150`, then the rest. The `--campaign`
name is the ledger key: a re-run continues, never repeats. After each day run
`npm run stats` and look at `delivery_status_counts`. If bounces pass about
3 percent of a day's sends, stop and look at the list before continuing:
a high bounce rate hurts every future email.

Anyone in the 480 who later signs up on the page gets the welcome as normal;
the ledger keeps the two apart.

## Everyday operation

- `npm run stats`: counts, failures, delivery states. `--release` also runs
  the dispatcher (held, queued and failed rows).
- A person says they never got the email: check `npm run stats` for a refused
  or failed row with their address. If they bounced before, the address is
  suppressed; fix the address, remove the suppression row in Supabase if it
  was a typo on their side, and have them sign up again.
- A person wants out but cannot find the link: `POST /api/admin/suppress`
  with their email, or just delete nothing and add a row to `suppressions`
  in Supabase. Either way, no more mail.
- Changing the meeting date: edit `startsOn` in `config/offers.ts`, push.
  Reminders already scheduled at Resend keep the OLD date: cancel them with
  the dispatcher after marking the rows, or simply accept it if the date is
  close. Ask Errol before changing a date that reminders are already set for.

## Adding an offer

1. Add an entry to `config/offers.ts` (copy `workshops`).
2. Write `content/emails/<welcome>.md`.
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

1. DNS for the sending domain is incomplete (DKIM or SPF missing or
   mistyped). `npm run check` shows the domain status; Resend's domain page
   shows which record failed.
2. The From domain is brand new. Volume ramps over days, never in one burst.
3. The address was typed wrong by the person. Nothing to fix on our side.
4. The person's own filter. Ask them to drag one message to the inbox.
Never work around any of this by sending from a Gmail address through a
third-party service; that is how the first campaign died.

## Reference

Statuses in the `sends` ledger: `sent`, `scheduled` (at Resend, future
time), `queued` (follow-up more than 30 days out, dispatcher handles it),
`held` (gate closed), `failed` (Resend error, retried up to 3 times),
`refused` (suppressed address, or no postal address), `cancelled`
(unsubscribed or bounced before a scheduled send went out, or a reminder
whose date passed).

Admin API (`Authorization: Bearer ADMIN_SECRET`): `preview`, `send-test`,
`signup`, `import`, `broadcast`, `release`, `suppress`, `stats`, `offers`.
The scripts cover all of them. Details at the top of
`app/api/admin/[action]/route.ts`.

Files: `config/` (what is offered, how the site reads), `content/emails/`
(the words), `lib/` (the machinery; `lib/email/send.ts` is the one path that
sends), `app/` (pages and API), `scripts/` (your tools), `supabase/schema.sql`
(the whole database).
