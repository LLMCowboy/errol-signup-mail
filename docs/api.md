# Admin API reference

`POST https://<SITE_URL>/api/admin/<action>` with `Authorization: Bearer <ADMIN_SECRET>`
and a JSON body. `GET /api/admin/stats` is the one GET. Every reply is JSON
with `ok`. `scripts/os.mjs` wraps all of this; `--k v` becomes `{ "k": "v" }`.

Every send below still passes the gate (`SEND_LIVE`), suppression and the
postal-address check in `lib/email/send.ts`.

## Email

| Action | Body | Does |
|---|---|---|
| `preview` | `template`, `offer?`, `name?`, `email?` | renders; returns subject, text, html, unresolved tokens |
| `send-test` | `template`, `to`, `offer?`, `name?` | one email, kind test |
| `signup` | `offer`, `email`, `name?`, `note?`, `tags?[]`, `sendWelcome?` | same as the public form: sign-up, welcome now, follow-ups |
| `broadcast` | `template`, `campaign`, `offer`, `tag?`, `limit?`, `dry?` (default true) | segment send under a campaign key; re-runs continue |
| `dispatch` (alias `release`) | `limit?` | run the dispatcher: held, queued, failed, due sequence steps |
| `suppress` | `email`, `reason?` | stop all mail to an address |
| `suppressions.remove` | `email`, `force?` | lift a link/manual suppression; `force:true` also bounces and complaints |
| `stats` (GET) | | counts, delivery states, failures, campaigns |
| `offers` | | the offers from config |

## Contacts

| Action | Body | Does |
|---|---|---|
| `contacts.search` | `q?`, `tag?`, `limit?`, `offset?` | list with offers, tags, suppression |
| `contacts.get` | `id` or `email` | contact, sign-ups, sends, notes, enrolments, suppression |
| `contacts.create` | `email`, `name?`, `tags?`, `about?`, `ig_username?`, `source?` | records only; merges into an existing contact |
| `contacts.update` | `id`, `name?`, `ig_username?`, `about?`, `tags?` | replaces the given fields |
| `contacts.note` | `id`, `body`, `author?` (default claude) | adds a note |
| `contacts.tag` | `id`, `add?[]`, `remove?[]` | |
| `contacts.tags` | | every tag with counts |
| `contacts.import` (alias `import`) | `rows:[{email,name?}]`, `offer?`, `tag?`, `source` | up to 500 rows; nothing sent |

## Metrics

| Action | Body | Does |
|---|---|---|
| `metrics.log` | `platform`, `metric`, `value`, `day?`, `note?`, `source?` | upsert one value |
| `metrics.latest` | | every metric's latest value, 7d and 30d change, sparkline |
| `metrics.series` | `platform`, `metric`, `days?` | the daily points |
| `metrics.recent` | `limit?` | last entries |
| `metrics.pull` | | run the connectors now |

## Sequences

| Action | Body | Does |
|---|---|---|
| `sequences.list` | | with enrolled, sent, delivered, opened, clicked, bounced, unsubscribed, waiting |
| `sequences.get` | `key`, `limit?` | sequence, steps, per-step stats, enrolments |
| `sequences.create` | `key`, `name`, `description?`, `steps?:[{template,delay_days}]` | |
| `sequences.update` | `key`, `name?`, `description?`, `status?` | status: draft, active, paused, archived |
| `sequences.steps` | `key`, `steps:[{template,delay_days}]` | replaces the list, renumbered |
| `sequences.enroll` | `key`, `offer?`, `tag?`, `emails?[]`, `contactIds?[]`, `confirm?` | dry unless `confirm:true`; skips suppressed and already-enrolled |
| `sequences.stop` | `enrollment_id`, `reason?` | cancels remaining steps |

## Templates

| Action | Body | Does |
|---|---|---|
| `templates.list` | | keys with source (db or file) and subject |
| `templates.get` | `key` | the resolved template |
| `templates.save` | `key`, `subject`, `preheader?`, `body_md`, `by?` | upsert into the database |
| `templates.seed` | | copy file templates into the database where missing |

## Other receivers (not admin)

- `POST /api/subscribe`: the public form (form-encoded or JSON).
- `POST /api/unsubscribe` and `GET /unsubscribe`: the two-step unsubscribe, also the RFC 8058 one-click target.
- `POST /api/webhooks/resend`: delivery events (Svix-signed).
- `POST /api/webhooks/manychat`: sign-ups from a DM flow (`x-webhook-secret`).
- `GET|POST /api/cron/daily`: connectors + dispatcher (`CRON_SECRET` or `ADMIN_SECRET`).
- `GET /api/health`: settings present (no values), database, domain status, the OS link.
- `POST /api/auth/login`, `POST /api/auth/logout`: the owner's session.
