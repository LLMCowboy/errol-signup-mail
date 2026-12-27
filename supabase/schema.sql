-- signup-mail: the whole database, in one file.
-- Paste into the Supabase SQL editor (Project -> SQL -> New query) and run.
-- Safe to re-run: everything is IF NOT EXISTS.

create extension if not exists citext;
create extension if not exists pgcrypto;

-- One row per person. Email is the identity; citext makes it case-insensitive.
create table if not exists contacts (
  id           uuid primary key default gen_random_uuid(),
  email        citext not null unique,
  name         text,
  first_name   text,
  source       text,              -- where we first met them: form, manychat, import
  ig_username  text,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- One row per person per offer. Repeat sign-ups update the row, not duplicate it.
create table if not exists signups (
  id           uuid primary key default gen_random_uuid(),
  contact_id   uuid not null references contacts(id) on delete cascade,
  offer        text not null,
  source       text,
  note         text,
  tags         text[] not null default '{}',
  consent_text text,
  ip_hash      text,
  times        int not null default 1,   -- how many times they submitted
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (contact_id, offer)
);

-- Every email we intend to send, one row each, forever. The unique
-- idempotency key is what makes a double send impossible: a retry of the same
-- logical email lands on the same row.
create table if not exists sends (
  id               uuid primary key default gen_random_uuid(),
  email            citext not null,
  contact_id       uuid references contacts(id) on delete set null,
  signup_id        uuid references signups(id) on delete set null,
  offer            text,
  template         text not null,
  kind             text not null check (kind in ('welcome','follow_up','broadcast','test')),
  campaign         text,
  idempotency_key  text not null unique,
  status           text not null check (status in ('queued','held','scheduled','sent','failed','refused','cancelled')),
  delivery_status  text,            -- from Resend webhooks: delivered, bounced, complained, ...
  due_at           timestamptz,     -- for follow-ups: when it should go
  provider_id      text,            -- Resend email id
  subject          text,
  error            text,
  vars             jsonb,           -- the tokens used to render, so a retry renders the same
  attempts         int not null default 0,
  sent_at          timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists sends_status_due on sends (status, due_at);
create index if not exists sends_email on sends (email);
create index if not exists sends_provider on sends (provider_id);
create index if not exists sends_campaign on sends (campaign, status);
create index if not exists sends_signup on sends (signup_id);

-- Addresses that must never receive mail again, and why.
create table if not exists suppressions (
  email        citext primary key,
  reason       text,
  source       text not null check (source in ('unsubscribe_link','resend_bounce','resend_complaint','manual')),
  created_at   timestamptz not null default now()
);

-- Raw webhook events from Resend, idempotent on the provider's event id.
create table if not exists events (
  id                  bigserial primary key,
  provider            text not null,
  event_type          text not null,
  provider_event_id   text,
  provider_message_id text,
  email               citext,
  payload             jsonb,
  occurred_at         timestamptz,
  created_at          timestamptz not null default now(),
  unique (provider, provider_event_id)
);

-- Lock the tables down. No policies means the anon/public key can read nothing;
-- the app uses the service role, which bypasses RLS on the server only.
alter table contacts     enable row level security;
alter table signups      enable row level security;
alter table sends        enable row level security;
alter table suppressions enable row level security;
alter table events       enable row level security;

-- Keep updated_at honest.
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'contacts_touch') then
    create trigger contacts_touch before update on contacts for each row execute function touch_updated_at();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'signups_touch') then
    create trigger signups_touch before update on signups for each row execute function touch_updated_at();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'sends_touch') then
    create trigger sends_touch before update on sends for each row execute function touch_updated_at();
  end if;
end $$;

-- Stats the dashboard-less admin call reads in one round trip.
create or replace view send_counts as
  select coalesce(offer, '(none)') as offer, kind, status, count(*)::int as n
  from sends group by 1, 2, 3;

-- ============================================================================
-- Errol OS additions: contacts as a CRM, templates in the database, sequences,
-- social metrics. Same rule: safe to re-run.
-- ============================================================================

alter table contacts add column if not exists tags  text[] not null default '{}';
alter table contacts add column if not exists about text;

-- Free-form notes on a person, newest first in the UI.
create table if not exists contact_notes (
  id          uuid primary key default gen_random_uuid(),
  contact_id  uuid not null references contacts(id) on delete cascade,
  body        text not null,
  author      text not null default 'owner',   -- owner | claude | system
  created_at  timestamptz not null default now()
);
create index if not exists contact_notes_contact on contact_notes (contact_id, created_at desc);

-- Email templates, editable in the browser. The files in content/emails/ seed
-- this table and remain the fallback for a key that is not here.
create table if not exists templates (
  key         text primary key,
  subject     text not null,
  preheader   text,
  body_md     text not null,
  updated_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- A sequence is an ordered list of templates with delays in days. People are
-- enrolled; each step becomes a ledger row due on its day; the daily
-- dispatcher sends what is due while the sequence is active.
create table if not exists sequences (
  id           uuid primary key default gen_random_uuid(),
  key          text not null unique,
  name         text not null,
  description  text,
  status       text not null default 'draft' check (status in ('draft','active','paused','archived')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists sequence_steps (
  id           uuid primary key default gen_random_uuid(),
  sequence_id  uuid not null references sequences(id) on delete cascade,
  step_number  int not null,
  template     text not null,
  delay_days   numeric not null default 0,   -- days after the previous step (step 1: after enrolment)
  unique (sequence_id, step_number)
);

create table if not exists enrollments (
  id              uuid primary key default gen_random_uuid(),
  sequence_id     uuid not null references sequences(id) on delete cascade,
  contact_id      uuid not null references contacts(id) on delete cascade,
  status          text not null default 'active' check (status in ('active','completed','stopped')),
  stopped_reason  text,
  started_at      timestamptz not null default now(),
  completed_at    timestamptz,
  unique (sequence_id, contact_id)
);
create index if not exists enrollments_contact on enrollments (contact_id);

alter table sends add column if not exists sequence_id   uuid references sequences(id) on delete set null;
alter table sends add column if not exists enrollment_id uuid references enrollments(id) on delete set null;
alter table sends add column if not exists step_number   int;
alter table sends add column if not exists opened_at     timestamptz;
alter table sends add column if not exists clicked_at    timestamptz;
alter table sends drop constraint if exists sends_kind_check;
alter table sends add constraint sends_kind_check check (kind in ('welcome','follow_up','broadcast','test','sequence'));
create index if not exists sends_enrollment on sends (enrollment_id);
create index if not exists sends_sequence on sends (sequence_id, step_number);

-- Daily snapshots of numbers worth watching: followers, subscribers, list size.
create table if not exists metrics (
  id          bigserial primary key,
  day         date not null,
  platform    text not null,     -- instagram, youtube, substack, podcast, email, ...
  metric      text not null,     -- followers, subscribers, views, downloads, contacts, ...
  value       numeric not null,
  source      text not null default 'manual',   -- manual | api | import | system
  note        text,
  created_at  timestamptz not null default now(),
  unique (day, platform, metric)
);
create index if not exists metrics_series on metrics (platform, metric, day desc);

alter table contact_notes  enable row level security;
alter table templates      enable row level security;
alter table sequences      enable row level security;
alter table sequence_steps enable row level security;
alter table enrollments    enable row level security;
alter table metrics        enable row level security;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'templates_touch') then
    create trigger templates_touch before update on templates for each row execute function touch_updated_at();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'sequences_touch') then
    create trigger sequences_touch before update on sequences for each row execute function touch_updated_at();
  end if;
end $$;

-- Per step of a sequence: what was planned, sent, delivered, opened, clicked, bounced.
create or replace view sequence_stats as
  select sequence_id, step_number,
         count(*)::int                                                                  as planned,
         count(*) filter (where status = 'sent')::int                                  as sent,
         count(*) filter (where delivery_status = 'delivered' or opened_at is not null)::int as delivered,
         count(*) filter (where opened_at is not null)::int                            as opened,
         count(*) filter (where clicked_at is not null)::int                           as clicked,
         count(*) filter (where delivery_status in ('bounced','complained'))::int      as bounced,
         count(*) filter (where status in ('queued','held'))::int                      as waiting,
         count(*) filter (where status in ('failed','refused'))::int                   as failed
  from sends where kind = 'sequence' and sequence_id is not null
  group by 1, 2;

-- People who unsubscribed after being enrolled, per sequence.
create or replace view sequence_unsubscribes as
  select e.sequence_id, count(*)::int as unsubscribed
  from enrollments e
  join contacts c on c.id = e.contact_id
  join suppressions su on su.email = c.email and su.source = 'unsubscribe_link' and su.created_at >= e.started_at
  group by 1;

-- One row per broadcast campaign.
create or replace view campaign_stats as
  select campaign, template,
         count(*)::int                                                                  as planned,
         count(*) filter (where status = 'sent')::int                                  as sent,
         count(*) filter (where delivery_status = 'delivered' or opened_at is not null)::int as delivered,
         count(*) filter (where opened_at is not null)::int                            as opened,
         count(*) filter (where clicked_at is not null)::int                           as clicked,
         count(*) filter (where delivery_status in ('bounced','complained'))::int      as bounced,
         count(*) filter (where status in ('queued','held'))::int                      as waiting,
         min(created_at)                                                               as first_at,
         max(sent_at)                                                                  as last_at
  from sends where kind = 'broadcast' and campaign is not null
  group by 1, 2;
