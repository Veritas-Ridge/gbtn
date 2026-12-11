-- ───────────────────────────────────────────────────────────────────────────
-- AI bridge — conversation captures.
--
-- One row per recorded conversation (Plaud, Granola, Omi, voice call, manual)
-- pushed in by Zapier, the CLI or an agent. external_id is the dedupe key so a
-- retried push cannot double-insert.
--
-- Lives in its own schema, ai_bridge, not public. Access is service-role only:
-- RLS is on with no policies, and anon/authenticated get no schema USAGE and
-- no table grants. Portal and client roles cannot see it.
--
-- To reach this schema through supabase-js (.schema('ai_bridge')), add
-- ai_bridge to Exposed schemas in the Supabase dashboard (Settings → API).
-- That is a dashboard setting, not something this file can do.
--
-- Re-running is the recovery path (no migration ledger). No begin/commit.
-- Apply with:
--   node scripts/migrate.mjs supabase/migrations/0040_ai_bridge_conversation_captures.sql
-- only when you choose to. Do not run it as part of a deploy.
-- ───────────────────────────────────────────────────────────────────────────

create schema if not exists ai_bridge;

create table if not exists ai_bridge.conversation_captures (
  id                uuid primary key default gen_random_uuid(),
  source            text not null,          -- 'plaud' | 'granola' | 'omi' | 'voice_call' | 'manual'
  external_id       text,                   -- dedupe key for Zapier/CLI retries
  scope             text not null,          -- 'personal' | 'gbtn' | 'client'
  client_slug       text,                   -- e.g. 'floor-daddy', null for personal
  title             text,
  recorded_at       timestamptz not null,
  duration_seconds  int,
  transcript        text,
  summary           text,
  speakers          jsonb,
  action_items      jsonb,
  raw_payload       jsonb,
  contact_id        uuid,                   -- → public.crm_contacts
  company_id        uuid,                   -- → public.crm_companies
  deal_id           uuid,                   -- → public.crm_deals
  created_by_agent  text,                   -- 'plaud_zapier' | 'claude' | 'ledger' | 'floor_daddy_os'
  status            text not null default 'ingested',
  error             text,
  created_at        timestamptz not null default now()
);

-- Inline constraints are skipped when the table already exists, so state
-- them by name. Drop + add matches 0033/0034.
alter table ai_bridge.conversation_captures
  drop constraint if exists conversation_captures_external_id_key;
alter table ai_bridge.conversation_captures
  add constraint conversation_captures_external_id_key unique (external_id);

alter table ai_bridge.conversation_captures
  drop constraint if exists conversation_captures_scope_check;
alter table ai_bridge.conversation_captures
  add constraint conversation_captures_scope_check
  check (scope = any (array['personal'::text, 'gbtn'::text, 'client'::text]));

-- A client-scoped capture must say which client.
alter table ai_bridge.conversation_captures
  drop constraint if exists conversation_captures_client_slug_check;
alter table ai_bridge.conversation_captures
  add constraint conversation_captures_client_slug_check
  check (scope <> 'client' or client_slug is not null);

alter table ai_bridge.conversation_captures
  drop constraint if exists conversation_captures_duration_check;
alter table ai_bridge.conversation_captures
  add constraint conversation_captures_duration_check
  check (duration_seconds is null or duration_seconds >= 0);

-- source, status and created_by_agent are left unconstrained on purpose:
-- their value lists are still growing.

-- Foreign keys. client_slug points at clients.slug (unique); a slug rename
-- follows through. CRM links null out if the CRM row is deleted, so a
-- transcript is never lost to a CRM cleanup.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversation_captures_client_slug_fkey'
      and conrelid = 'ai_bridge.conversation_captures'::regclass
  ) then
    alter table ai_bridge.conversation_captures
      add constraint conversation_captures_client_slug_fkey
      foreign key (client_slug) references public.clients (slug) on update cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'conversation_captures_contact_id_fkey'
      and conrelid = 'ai_bridge.conversation_captures'::regclass
  ) then
    alter table ai_bridge.conversation_captures
      add constraint conversation_captures_contact_id_fkey
      foreign key (contact_id) references public.crm_contacts (id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'conversation_captures_company_id_fkey'
      and conrelid = 'ai_bridge.conversation_captures'::regclass
  ) then
    alter table ai_bridge.conversation_captures
      add constraint conversation_captures_company_id_fkey
      foreign key (company_id) references public.crm_companies (id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'conversation_captures_deal_id_fkey'
      and conrelid = 'ai_bridge.conversation_captures'::regclass
  ) then
    alter table ai_bridge.conversation_captures
      add constraint conversation_captures_deal_id_fkey
      foreign key (deal_id) references public.crm_deals (id) on delete set null;
  end if;
end $$;

create index if not exists conversation_captures_recorded_at_idx
  on ai_bridge.conversation_captures (recorded_at desc);
create index if not exists conversation_captures_client_slug_idx
  on ai_bridge.conversation_captures (client_slug, recorded_at desc)
  where client_slug is not null;
create index if not exists conversation_captures_contact_id_idx
  on ai_bridge.conversation_captures (contact_id) where contact_id is not null;
create index if not exists conversation_captures_company_id_idx
  on ai_bridge.conversation_captures (company_id) where company_id is not null;
create index if not exists conversation_captures_deal_id_idx
  on ai_bridge.conversation_captures (deal_id) where deal_id is not null;

alter table ai_bridge.conversation_captures enable row level security;
-- No policies: service-role / owner only. Do not add client policies here.

-- A new schema does not inherit public's grants. service_role needs USAGE to
-- reach the table at all; anon and authenticated get nothing, and any grant
-- a default privilege may have added is revoked.
grant usage on schema ai_bridge to service_role;
grant select, insert, update, delete on table ai_bridge.conversation_captures to service_role;
revoke all on schema ai_bridge from anon, authenticated;
revoke all on table ai_bridge.conversation_captures from anon, authenticated;
