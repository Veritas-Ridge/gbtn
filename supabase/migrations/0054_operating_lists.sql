-- Quote and job lists from Jobber, for clients who turn them on.
--
-- operating_connections.read (0049) stays monthly totals with no names. This is
-- the one place that holds names: customers and salespeople on open quotes, won
-- quotes with no job yet, open jobs, and finished jobs not fully billed.
--
-- A row means an admin turned the lists on (`allowed_by`, `allowed_at`). No row,
-- nothing is read or kept. Turning them off deletes the row, and disconnecting
-- Jobber deletes it too through the foreign key. Each read replaces the last.
--
-- RLS on with no policy at all: only the service role reads or writes it, behind
-- manage_users (turn on and off) or financials (see the lists).
--
-- Additive, safe to run again, and off for every client until someone turns it
-- on. The code works before this is run: the switch just doesn't show. Needs 0049.
--   node scripts/migrate.mjs supabase/migrations/0054_operating_lists.sql

create table if not exists public.operating_lists (
  client_id  uuid not null,
  provider   text not null check (provider = 'jobber'),
  allowed_by uuid references auth.users (id) on delete set null,
  allowed_at timestamptz not null default now(),
  lists      jsonb,
  read_at    timestamptz,
  last_error text,
  primary key (client_id, provider),
  foreign key (client_id, provider)
    references public.operating_connections (client_id, provider) on delete cascade
);

alter table public.operating_lists enable row level security;

revoke all on table public.operating_lists from public, anon, authenticated;
grant select, insert, update, delete on table public.operating_lists to service_role;
