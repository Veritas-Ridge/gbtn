-- Vantage as a HighLevel Marketplace app: sign in instead of a pasted token.
--
--   operating_connections   learns how a connection was made (`via`), which
--                           HighLevel company it sits under, and that it can be
--                           disconnected from the other side.
--   crm_pending_installs    an install whose owner hasn't signed in to Vantage
--                           yet. It lasts one hour, tokens included.
--
-- One HighLevel location belongs to one workspace at a time. The unique index is
-- the rule; the checks in the app only make the message kinder. If a location is
-- already connected twice, this stops and changes nothing.
--
-- `secret` and `access_token` are AES-256-GCM ciphertext, as in 0049. The claim
-- and signup values are stored as SHA-256 hashes, never as themselves.
--
-- RLS on with no policy at all: only the service role reads or writes these.
--
-- RUN THIS BEFORE THE CODE THAT USES IT GOES LIVE. It is additive, the code
-- before it keeps working, and it is safe to run again. Needs 0049 and 0050.
--   node scripts/migrate.mjs supabase/migrations/0052_crm_app_installs.sql

do $$
begin
  if exists (
    select 1 from public.operating_connections
    where provider = 'gohighlevel' and account_id is not null
    group by account_id having count(*) > 1
  ) then
    raise exception 'A HighLevel location is connected to more than one workspace. Disconnect it from all but one, then run this again.';
  end if;
end $$;

alter table public.operating_connections add column if not exists via text not null default 'key';
alter table public.operating_connections add column if not exists company_id text;
alter table public.operating_connections add column if not exists disconnected_at timestamptz;
-- An uninstall deletes the tokens and keeps the row, so the page can say why.
alter table public.operating_connections alter column secret drop not null;

alter table public.operating_connections drop constraint if exists operating_connections_via_check;
alter table public.operating_connections add constraint operating_connections_via_check check (via in ('key', 'app'));
alter table public.operating_connections drop constraint if exists operating_connections_secret_check;
alter table public.operating_connections add constraint operating_connections_secret_check
  check (secret is not null or disconnected_at is not null);

create unique index if not exists uq_operating_connections_location
  on public.operating_connections (account_id)
  where provider = 'gohighlevel' and disconnected_at is null;

create table if not exists public.crm_pending_installs (
  id                uuid primary key default gen_random_uuid(),
  claim_hash        text not null unique,
  location_id       text not null,
  location_name     text,
  company_id        text,
  secret            text not null,
  access_token      text not null,
  access_expires_at timestamptz not null,

  -- Set once a person is known. Nobody else can finish the install after that.
  user_id           uuid references auth.users (id) on delete cascade,

  -- A new person's login. The address is proven by the link, then the login is made.
  signup_email      text,
  signup_name       text,
  signup_company    text,
  signup_hash       text unique,
  signup_used_at    timestamptz,
  signup_sends      integer not null default 0,

  claimed_at        timestamptz,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null default now() + interval '1 hour'
);

create index if not exists idx_crm_pending_installs_expires on public.crm_pending_installs (expires_at);
create index if not exists idx_crm_pending_installs_location on public.crm_pending_installs (location_id);

alter table public.crm_pending_installs enable row level security;
revoke all on table public.crm_pending_installs from public, anon, authenticated;
grant select, insert, update, delete on table public.crm_pending_installs to service_role;

-- Expired installs go, tokens and all, whether or not anyone visits. Plain SQL,
-- so there is no route to keep in step. Skipped where pg_cron isn't installed.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'crm-pending-installs';
    perform cron.schedule('crm-pending-installs', '*/10 * * * *',
      'delete from public.crm_pending_installs where expires_at < now()');
  end if;
end $$;
