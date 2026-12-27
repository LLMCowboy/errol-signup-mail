# Email: welcomes, sequences, broadcasts, templates

Three ways an email leaves this system:

| Kind | Trigger | Timing | Where configured |
|---|---|---|---|
| welcome + follow_up | a sign-up on a public page, ManyChat, or `signup` | welcome at once; follow-ups on their date (Resend scheduled_at, cancellable) | `config/offers.ts` |
| sequence | enrolling a person | step 1 with delay 0 at once; later steps on their day by the daily dispatcher, only while the sequence is active | the OS Email page, or `sequences.*` |
| broadcast | a command | now, in batches, under a campaign name | `npm run broadcast`, or the admin `broadcast` action |

All three pass through the same send path and the same gate.

## Templates

A template is a key (`book-club-welcome`), a subject, an optional preview
line and a markdown body with `{{tokens}}`. The database copy wins; the file
in `content/emails/` is the fallback and the seed.

    node scripts/os.mjs templates list
    node scripts/os.mjs templates get --key book-club-welcome
    node scripts/os.mjs templates save --key book-club-welcome --file content/emails/book-club-welcome.md
    node scripts/os.mjs templates save --key class-announcement --subject "First class: 14 February" --body_md "{{greeting}} ..."
    node scripts/os.mjs templates seed            # copy every file into the database where missing
    npm run test:send -- --template class-announcement --to <Errol> --name Errol

Tokens: `{{greeting}}` ("Hey Jane," or "Hey,"), `{{first_name}}`, `{{name}}`,
`{{email}}`, `{{offer_title}}`, `{{starts_on}}`, `{{site_name}}`, `{{site_url}}`,
`{{sender_name}}`, `{{reply_to}}`, `{{sequence_name}}`, plus the offer's own
(`book_title`, `book_link`, `meeting_schedule`, `meeting_link`, `reply_window`).
`{{unsubscribe_url}}` and `{{postal_address}}` exist but the footer already
uses them; do not add a second footer. Unknown tokens stay visible so a typo
shows in the test send.

Write in Errol's voice: plain, first person, short paragraphs, one thing per
email, no hype, no exclamation marks. Read every new template to him before
it is used.

## Sequences

Create, define the steps, test, activate, enrol.

    node scripts/os.mjs sequences create --key new-follower --name "New follower welcome" --steps "nf-hello:0,nf-the-club:3,nf-one-on-one:10"
    node scripts/os.mjs sequences get --key new-follower
    node scripts/os.mjs sequences steps --key new-follower --steps "nf-hello:0,nf-the-club:4"   # replaces the list
    node scripts/os.mjs sequences update --key new-follower --status active

Delays are days after the previous step; step 1 at 0 means "immediately on
enrolment". Steps go out on the daily run at 14:00 UTC (7am Mountain), or when
someone presses "Run the dispatcher now" on the Email page, or:

    node scripts/os.mjs dispatch

Enrol: always dry first, then confirm.

    node scripts/os.mjs sequences enroll --key new-follower --tag never-received
    node scripts/os.mjs sequences enroll --key new-follower --tag never-received --confirm
    node scripts/os.mjs sequences enroll --key new-follower --offer workshops --confirm
    node scripts/os.mjs sequences enroll --key new-follower --emails a@x.com,b@y.com --confirm

Suppressed addresses and people already in the sequence are skipped. Someone
who unsubscribes mid-sequence has their remaining steps cancelled by the
suppression itself.

Status: `draft` (nothing goes out, enrolment allowed), `active`, `paused`
(nothing goes out, nothing lost, due steps wait), `archived`.

Stop one person: `node scripts/os.mjs sequences stop --enrollment_id <uuid>`.

## Broadcasts

One template to a segment, under a campaign name that keys the ledger, in
batches with a cap. Dry by default. See `scripts/broadcast.mjs` and CLAUDE.md
step 8 for the re-engagement plan (100 a day on a fresh domain).

## Metrics on email

- Dashboard and Email page: sent, delivered, opened, clicked, bounced, unsubscribed per sequence; the same per broadcast campaign; per step inside a sequence.
- Delivery and bounces need the Resend webhook (`RESEND_WEBHOOK_SECRET`). Opens and clicks need, in addition, open tracking turned on for the sending domain in Resend (Domains, the domain, Tracking). Opens are inflated by Apple Mail privacy; read them as a trend.
- `node scripts/os.mjs stats` returns `campaigns` and `delivery_status_counts`.
