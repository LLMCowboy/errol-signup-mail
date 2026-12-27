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
