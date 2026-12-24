-- ───────────────────────────────────────────────────────────────────────────
-- Phase 43: Acquire runs the firm. Archived companies, mailbox and calendar
-- sync, portal invites, onboarding due dates, GBTN's own QuickBooks, hours by
-- month, and what an hour costs.
--
-- This repo is PUBLIC: no client name, fee, rate or term belongs in this file.
--
-- Access: every table below is service role only (RLS on, no policies, no
-- grants to anon or authenticated). They hold tokens, invite hashes, billing
-- and pay, and the app gates each read and write with assertStaff() or
-- assertAdmin(). The one exception is crm_calendar_events, which staff may read.
--
-- Additive and idempotent: re-running is the recovery path.
--   node scripts/migrate.mjs supabase/migrations/0043_crm_run_the_firm.sql
-- ───────────────────────────────────────────────────────────────────────────

-- ── 1. Put junk leads away without deleting them ────────────────────────────
alter table public.crm_companies
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users (id) on delete set null;
create index if not exists idx_crm_companies_live on public.crm_companies (name) where archived_at is null;

-- ── 2. Synced history never lands twice ─────────────────────────────────────
-- Plain (not partial) so PostgREST can name it in ON CONFLICT; NULLs are distinct.
alter table public.crm_activities add column if not exists external_id text;
create unique index if not exists uq_crm_activities_external on public.crm_activities (external_id);

-- ── 3. Microsoft 365 mailbox, one per staff member ──────────────────────────
create table if not exists public.crm_mail_connections (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  email             text not null,
  refresh_token     text,                 -- sealed (AES-256-GCM), never plaintext
  synced_through    timestamptz,          -- mail read up to here
  last_synced_at    timestamptz,
  last_error        text,
  needs_reconnect   boolean not null default false,
  connected_at      timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists public.crm_calendar_events (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  external_id  text not null,
  company_id   uuid references public.crm_companies (id) on delete cascade,
  contact_id   uuid references public.crm_contacts (id) on delete cascade,
  subject      text,
  location     text,
  web_link     text,
  is_all_day   boolean not null default false,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  logged_at    timestamptz,               -- when it became a history entry
  synced_at    timestamptz not null default now()
);
create unique index if not exists uq_crm_calendar_events on public.crm_calendar_events (user_id, external_id);
create index if not exists idx_crm_calendar_events_start on public.crm_calendar_events (starts_at);

comment on table public.crm_calendar_events is
  'Only events with a known CRM contact on them. Everything else on the calendar is never stored.';

-- ── 4. Portal invites ───────────────────────────────────────────────────────
create table if not exists public.portal_invites (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references public.clients (id) on delete cascade,
  crm_contact_id  uuid references public.crm_contacts (id) on delete set null,
  email           text not null,
  full_name       text not null,
  role            text not null check (role in ('admin','finance','ops','marketing')),
  token_hash      text not null unique,   -- SHA-256; the link itself is never stored
  expires_at      timestamptz not null,
  accepted_at     timestamptz,
  accepted_by     uuid references auth.users (id) on delete set null,
  revoked_at      timestamptz,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists idx_portal_invites_client on public.portal_invites (client_id, created_at desc);

-- ── 5. Onboarding due dates and who ticked it ───────────────────────────────
alter table public.onboarding_items
  add column if not exists due_on      date,
  add column if not exists received_by uuid references auth.users (id) on delete set null;

-- ── 6. GBTN's own QuickBooks (read only), apart from every client's ─────────
create table if not exists public.firm_qbo_connection (
  id                 uuid primary key default gen_random_uuid(),
  singleton          boolean not null default true unique check (singleton),
  realm_id           text not null,
  environment        text not null check (environment in ('sandbox','production')),
  company_name       text,
  access_token       text,                -- sealed
  refresh_token      text,                -- sealed
  access_expires_at  timestamptz,
  refresh_expires_at timestamptz,
  connected_by       uuid references auth.users (id) on delete set null,
  connected_at       timestamptz not null default now(),
  disconnected_at    timestamptz,
  last_synced_at     timestamptz,
  last_error         text,
  updated_at         timestamptz not null default now()
);

create table if not exists public.crm_qbo_customers (
  customer_id  text primary key,
  name         text not null,
  company_id   uuid references public.crm_companies (id) on delete set null,
  ignored      boolean not null default false,
  synced_at    timestamptz not null default now()
);
create index if not exists idx_crm_qbo_customers_company on public.crm_qbo_customers (company_id);

create table if not exists public.crm_billing (
  doc_key      text primary key,          -- '<kind>:<QuickBooks Id>'
  kind         text not null check (kind in ('invoice','sales_receipt','credit_memo','refund')),
  customer_id  text not null references public.crm_qbo_customers (customer_id) on delete cascade,
  doc_number   text,
  txn_date     date not null,
  due_date     date,
  total        numeric not null,          -- signed: credits and refunds are negative
  balance      numeric not null,          -- signed: what is still owed to GBTN
  synced_at    timestamptz not null default now()
);
create index if not exists idx_crm_billing_customer on public.crm_billing (customer_id, txn_date);

comment on table public.crm_billing is
  'A copy of GBTN''s own sales documents in QuickBooks, replaced on each sync. QuickBooks is the record; nothing here is ever written back.';

-- ── 7. Hours by person, company and month ───────────────────────────────────
-- One estimate a month for GBTN's own margin view. Not a timesheet: no days, no
-- start and stop, nothing tied to an engagement or a bill.
create table if not exists public.crm_monthly_hours (
  user_id     uuid not null references auth.users (id) on delete cascade,
  company_id  uuid not null references public.crm_companies (id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  hours       numeric not null check (hours > 0 and hours <= 744),
  updated_at  timestamptz not null default now(),
  primary key (user_id, company_id, month)
);
create index if not exists idx_crm_monthly_hours_company on public.crm_monthly_hours (company_id, month);

create table if not exists public.crm_staff_cost (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  hourly_cost  numeric not null check (hourly_cost >= 0 and hourly_cost <= 10000),
  updated_by   uuid references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now()
);

-- ── 8. Access ───────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['crm_mail_connections','crm_calendar_events','portal_invites','firm_qbo_connection',
                           'crm_qbo_customers','crm_billing','crm_monthly_hours','crm_staff_cost'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

grant select on table public.crm_calendar_events to authenticated;
drop policy if exists crm_calendar_events_staff_read on public.crm_calendar_events;
create policy crm_calendar_events_staff_read on public.crm_calendar_events
  for select using (public.is_staff());
