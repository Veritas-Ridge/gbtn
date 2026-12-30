-- The Gut Check report GBTN prepares for a client: one per client.
--
-- `draft` is what GBTN is still working on. `published` is a snapshot of it as
-- reviewed, and the only part a client ever sees. Saving a draft never changes
-- what was published.
--
-- RLS on with no policy at all, because a row holds the draft too. Only the
-- service role reads or writes it (lib/gut-check-report/service.ts), behind
-- requireCapability financials (published) or assertAdmin (draft and writes).
--
-- Additive and safe to run again. Until it's run, the Gut Check page says the
-- report isn't ready and nothing else changes.
--   node scripts/migrate.mjs supabase/migrations/0056_gut_check_reports.sql

create table if not exists public.gut_check_reports (
  client_id     uuid primary key references public.clients (id) on delete cascade,
  draft         jsonb not null check (jsonb_typeof(draft) = 'object'),
  published     jsonb check (published is null or jsonb_typeof(published) = 'object'),
  published_at  timestamptz,
  published_by  uuid references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users (id) on delete set null
);

alter table public.gut_check_reports enable row level security;
revoke all on table public.gut_check_reports from public, anon, authenticated;
grant select, insert, update, delete on table public.gut_check_reports to service_role;
