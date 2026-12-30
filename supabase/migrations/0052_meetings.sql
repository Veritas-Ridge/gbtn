-- ───────────────────────────────────────────────────────────────────────────
-- 0052_meetings.sql: GBTN's own video meetings, carried by Twilio Video.
--
-- A meeting with no client_id is GBTN's. One with a client_id was made in that
-- client's portal and belongs to them. Guests never sign in: they knock with a
-- name, and a host lets them in.
--
-- RLS on with no policy at all: only the service role reads or writes these.
-- Who may see a meeting is decided in lib/meetings/service.ts, because it turns
-- on who hosted it and not only on which client it belongs to.
--
-- Additive and safe to run again. Needs 0020, 0045.
--   node scripts/migrate.mjs supabase/migrations/0052_meetings.sql
-- ───────────────────────────────────────────────────────────────────────────

create table if not exists public.meetings (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  title           text not null,
  client_id       uuid references public.clients (id) on delete cascade,
  host_id         uuid references auth.users (id) on delete set null,
  status          text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  starts_at       timestamptz not null default now(),
  minutes         integer not null default 45 check (minutes between 5 and 240),
  started_at      timestamptz,
  ended_at        timestamptz,
  room_sid        text unique,

  -- off: never asked for. waiting: asked for, not running yet. stopping: someone
  -- said no while it was starting, and they stay outside until it has stopped.
  -- declined: someone said no, and nothing turns it back on for this meeting.
  transcription   text not null default 'waiting'
                  check (transcription in ('off', 'waiting', 'starting', 'on', 'stopping', 'declined', 'failed')),
  transcription_at timestamptz,
  notes_status    text not null default 'none'
                  check (notes_status in ('none', 'pending', 'building', 'ready', 'failed')),
  notes           jsonb,
  notes_error     text,
  notes_started_at timestamptz,

  -- GBTN's own meetings only.
  contact_id      uuid references public.crm_contacts (id) on delete set null,
  company_id      uuid references public.crm_companies (id) on delete set null,
  deal_id         uuid references public.crm_deals (id) on delete set null,
  activity_id     bigint references public.crm_activities (id) on delete set null,
  booking_uri     text unique,
  -- Made by opening the host's lasting link with nothing booked.
  via_link        boolean not null default false,

  created_at      timestamptz not null default now()
);
create index if not exists idx_meetings_client on public.meetings (client_id, starts_at desc);
create index if not exists idx_meetings_host on public.meetings (host_id, starts_at desc);

-- One lasting link per GBTN host, to paste into Calendly.
create table if not exists public.meeting_rooms (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.meeting_people (
  id           uuid primary key default gen_random_uuid(),
  meeting_id   uuid not null references public.meetings (id) on delete cascade,
  user_id      uuid references auth.users (id) on delete set null,
  name         text not null,
  role         text not null check (role in ('host', 'guest')),
  status       text not null default 'waiting' check (status in ('waiting', 'admitted', 'denied', 'removed')),
  -- null when the meeting has no transcription, so nobody was asked.
  consent      boolean,
  secret_hash  text not null,
  seen_at      timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
create index if not exists idx_meeting_people_meeting on public.meeting_people (meeting_id, status);

-- One row per connection, keyed on Twilio's id, so a repeated callback changes
-- nothing. This is what the monthly allowance is counted from.
create table if not exists public.meeting_connections (
  participant_sid text primary key,
  meeting_id      uuid not null references public.meetings (id) on delete cascade,
  person_id       uuid references public.meeting_people (id) on delete set null,
  connected_at    timestamptz not null,
  seconds         integer
);
create index if not exists idx_meeting_connections_meeting on public.meeting_connections (meeting_id);

create table if not exists public.meeting_lines (
  id          bigint generated always as identity primary key,
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  person_id   uuid references public.meeting_people (id) on delete set null,
  line_key    text not null,
  said_at     timestamptz not null,
  body        text not null,
  unique (meeting_id, line_key)
);

-- Minutes a client may use each month, added up across everyone on the call.
-- No row means the default in lib/meetings/types.ts.
create table if not exists public.meeting_allowances (
  client_id  uuid primary key references public.clients (id) on delete cascade,
  minutes    integer not null check (minutes between 0 and 100000),
  updated_at timestamptz not null default now()
);

create or replace function public.meeting_seconds_used(p_client uuid, p_since timestamptz)
returns bigint
language sql
stable
set search_path = public
as $$
  -- Someone whose goodbye never arrived counts until the meeting ended, and
  -- never past the four hours Twilio allows.
  select coalesce(sum(coalesce(c.seconds,
           greatest(0, least(extract(epoch from coalesce(m.ended_at, now()) - c.connected_at), 14400))::integer)), 0)::bigint
    from public.meeting_connections c
    join public.meetings m on m.id = c.meeting_id
   where m.client_id = p_client and c.connected_at >= p_since;
$$;

do $$
declare t text;
begin
  foreach t in array array['meetings', 'meeting_rooms', 'meeting_people',
                           'meeting_connections', 'meeting_lines', 'meeting_allowances'] loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('revoke all on table public.%I from public, anon, authenticated;', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role;', t);
  end loop;
end $$;

-- Supabase grants new functions to the browser roles by default.
revoke all on function public.meeting_seconds_used(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.meeting_seconds_used(uuid, timestamptz) to service_role;
