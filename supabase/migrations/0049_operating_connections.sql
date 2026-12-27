-- The system each client runs its work in, for the CFO Briefing: Clockify for a
-- firm that bills hours, Jobber for a field service company. One row per client
-- and system. (RFMS and Razzle keep their own tables; see 0047.)
--
-- `read` holds MONTHLY TOTALS ONLY: hours, counts and dollars by month. No
-- customer, project, job or staff names are ever stored, so this table can't
-- leak who a client works for. A pull replaces `read` in one update and a pull
-- that fails or comes back short leaves the last good one in place.
--
-- `secret` and `access_token` are AES-256-GCM ciphertext (lib/vantage/qbo/crypto.ts,
-- keyed by QBO_TOKEN_ENC_KEY), never plain text. `token_lock_until` keeps two
-- requests from refreshing a Jobber token at once: its refresh tokens rotate.
--
-- RLS on with no policy at all: only the service role reads or writes it, behind
-- manage_users (connect) or financials (the briefing).
--
-- Additive and safe to run again. Nothing changes for anyone until a system is
-- connected on the Vantage page.
--   node scripts/migrate.mjs supabase/migrations/0049_operating_connections.sql

create table if not exists public.operating_connections (
  client_id         uuid not null references public.clients (id) on delete cascade,
  provider          text not null check (provider in ('clockify', 'jobber')),
  account_id        text,
  account_name      text,
  secret            text not null,
  access_token      text,
  access_expires_at timestamptz,
  token_lock_until  timestamptz,
  read              jsonb,
  read_at           timestamptz,
  last_attempt_at   timestamptz,
  last_error        text,
  connected_by      uuid references auth.users (id) on delete set null,
  connected_at      timestamptz not null default now(),
  primary key (client_id, provider)
);

alter table public.operating_connections enable row level security;

revoke all on public.operating_connections from anon, authenticated;
grant select, insert, update, delete on public.operating_connections to service_role;
