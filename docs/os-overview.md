# The OS: overview for Claude

The OS is the owner's back office at `/os`. The same address shows the
sign-in card until the owner enters `OWNER_PASSWORD`. Everything on its screens is also reachable through the
admin API (`/api/admin/<action>`, bearer `ADMIN_SECRET`), which is what you
use, through `scripts/os.mjs`. Both call the same functions in `lib/`, so the
screen and the command never disagree.

## Screens and what they are for

| Screen | Path | Purpose |
|---|---|---|
| Dashboard | `/os` | the week in numbers, latest sign-ups, failed sends, the four headline metrics |
| Contacts | `/os/contacts` | everyone with an email: search, tags, notes, timeline, mail on/off, import |
| Email | `/os/email` | sequences, templates, broadcast results, the dispatcher |
| Metrics | `/os/metrics` | followers, subscribers, list size by day; manual entry and connectors |
| Help | `/os/help` | orientation for Errol, including what to say to you |

## The data model (supabase/schema.sql)

- `contacts`: one row per email. `tags text[]`, `about`, `ig_username`, `source`.
- `contact_notes`: dated notes on a person (`author`: owner, claude, system).
- `signups`: contact × offer (book-club, mentorship, workshops), with `tags`, `note`, `source`, how many times they submitted.
- `sends`: the ledger. One row per intended email, forever. `kind` is welcome, follow_up, broadcast, test or sequence; `status` is queued, held, scheduled, sent, failed, refused or cancelled; `delivery_status`, `opened_at`, `clicked_at` arrive from Resend's webhook. `idempotency_key` is unique: nothing is ever sent twice.
- `suppressions`: addresses that must never receive mail again, with `source` (unsubscribe_link, resend_bounce, resend_complaint, manual).
- `templates`: the email texts, editable; seeded from `content/emails/*.md`, which remain the fallback.
- `sequences`, `sequence_steps`, `enrollments`: multi-step email with day delays. A step is a `sends` row with `due_at`.
- `metrics`: `(day, platform, metric) -> value`, with `source` (manual, api, system, claude).
- `events`: raw Resend webhook events, idempotent.
- Views: `send_counts`, `sequence_stats`, `sequence_unsubscribes`, `campaign_stats`.

## How sending works, in one paragraph

Every email goes through `sendTemplate` in `lib/email/send.ts`: ledger row
first (unique key), then suppression check, then the gate (`SEND_LIVE`), then
the postal-address check, then render (template from the database, else the
file, plus the automatic footer), then Resend. A welcome is sent at once. A
sign-up follow-up within 30 days is handed to Resend with a scheduled time;
further out it waits as `queued`. A sequence step is never pre-scheduled: it
waits as `queued` until its day and the daily dispatcher (14:00 UTC) sends it
while the sequence is `active`, so pausing always wins. Held rows (gate
closed) are released by the dispatcher once the gate opens.

## Your tools

- `node scripts/os.mjs <resource> <verb> --k v` for everything in the OS (see the top of that file and docs/api.md).
- `npm run check`, `npm run test:send`, `npm run import`, `npm run broadcast`, `npm run stats` from the first version still work.
- Local settings you need: `APP_URL` and `ADMIN_SECRET` in `.env.local`. Nothing else.

## Rules that do not bend

1. You never send to anyone but Errol unless he says so in the chat, for that send. Dry runs first; counts read back to him; then `--confirm` or `--live`.
2. You never change `SEND_LIVE`, never edit `lib/email/send.ts` to skip a check, never add a follow-up or a sequence step he did not ask for.
3. Notes you write carry `author: claude`. Metrics you log carry `source: claude`. He can see what came from you.
4. Secrets are never printed, never committed, never pasted into chat.
5. When a person asked to be left alone (any suppression), that is the end of it. Only Errol removes a suppression, and only for a typo he is sure about.
