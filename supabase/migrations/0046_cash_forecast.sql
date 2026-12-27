-- 13 week cash forecast, one per client.
--
--   cash_forecasts       the latest read of QuickBooks (bank balances, open
--                        invoices and bills), the plan GBTN keeps on top of
--                        it, and the snapshot the client was last shown.
--   cash_forecast_weeks  the forecast as it stood at its first refresh each
--                        week, so last week's call can be checked against
--                        what the bank account did.
--
-- `published` is a SNAPSHOT: a refresh or an edit never changes what a client
-- sees until GBTN publishes again.
--
-- Writes: service role only (lib/cash-forecast/service.ts, behind assertAdmin).
-- cash_forecasts holds unpublished work, so RLS lets only platform admins read
-- it; the portal reads `published` with the service role after
-- requireCapability(financials). No client write policies, by design.
--
-- Additive and idempotent: re-running is the recovery path.
--   node scripts/migrate.mjs supabase/migrations/0046_cash_forecast.sql

create table if not exists public.cash_forecasts (
  client_id     uuid primary key references public.clients (id) on delete cascade,
  -- The QuickBooks company `pull` came from; a different one is ignored.
  realm_id      text,
  pull          jsonb,
  pulled_at     timestamptz,
  settings      jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  items         jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  published     jsonb,
  published_at  timestamptz,
  published_by  uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.cash_forecasts enable row level security;

drop policy if exists cash_forecasts_admin_read on public.cash_forecasts;
create policy cash_forecasts_admin_read on public.cash_forecasts
  for select using ( public.is_admin() );

create table if not exists public.cash_forecast_weeks (
  client_id   uuid not null references public.clients (id) on delete cascade,
  -- Monday.
  week_start  date not null,
  -- The day it was read. The opening balance is that morning's.
  taken_on    date not null,
  opening     numeric(20, 2) not null,
  -- Forecast cash at the end of each of the 13 weeks.
  ending      jsonb not null check (jsonb_typeof(ending) = 'array'),
  created_at  timestamptz not null default now(),
  primary key (client_id, week_start)
);

alter table public.cash_forecast_weeks enable row level security;

drop policy if exists cash_forecast_weeks_admin_read on public.cash_forecast_weeks;
create policy cash_forecast_weeks_admin_read on public.cash_forecast_weeks
  for select using ( public.is_admin() );
