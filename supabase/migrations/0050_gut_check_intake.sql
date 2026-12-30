-- ───────────────────────────────────────────────────────────────────────────
-- 0050_gut_check_intake.sql: from a Gut Check form to an assessment waiting
-- for review before the call.
--
-- One row per Gut Check submission that booked its 30 minute review. It ties
-- together the form, the Calendly booking, the prospect's workspace, their
-- portal invite and the assessment the AI drafts from what they connect.
--
-- `assessment` is a STAFF DRAFT. It can rest on account mappings nobody has
-- approved yet, so only GBTN admins read it (requireAdmin on the page), and
-- nothing in it is shown to the prospect.
--
-- RLS on with no policy at all: only the service role reads or writes it,
-- behind manage_users (the prospect's own page) or requireAdmin (the queue).
--
-- Also lets operating_connections (0049) hold Housecall Pro and GoHighLevel.
-- The rule there is unchanged: monthly totals only, never names. ServiceTitan is
-- left out on purpose: see the note in lib/operating/service.ts.
--
-- Additive and safe to run again. Needs 0035, 0043, 0045 and 0049.
--   node scripts/migrate.mjs supabase/migrations/0050_gut_check_intake.sql
-- ───────────────────────────────────────────────────────────────────────────

create table if not exists public.gut_check_intakes (
  id               uuid primary key default gen_random_uuid(),
  submission_id    uuid not null unique references public.gut_check_submissions (id) on delete cascade,
  client_id        uuid unique references public.clients (id) on delete set null,
  crm_contact_id   uuid references public.crm_contacts (id) on delete set null,

  -- The call. A reschedule moves both of these.
  invitee_uri      text,
  call_at          timestamptz,
  call_status      text not null default 'scheduled' check (call_status in ('scheduled', 'cancelled')),

  -- Workspace and invite. setup_error says why a person has to step in.
  setup_status     text not null default 'pending' check (setup_status in ('pending', 'done', 'needs_person')),
  setup_error      text,
  setup_attempts   integer not null default 0,
  setup_lock_until timestamptz,
  invited_at       timestamptz,

  -- The prospect says they have sent everything they're going to.
  owner_done_at    timestamptz,

  -- The assessment. build_after is when it is next due; null means nothing new.
  build_status     text not null default 'waiting' check (build_status in ('waiting', 'building', 'ready', 'failed')),
  build_after      timestamptz,
  build_started_at timestamptz,
  build_attempts   integer not null default 0,
  build_error      text,
  assessment       jsonb,
  built_at         timestamptz,
  notified_at      timestamptz,
  reviewed_at      timestamptz,
  reviewed_by      uuid references auth.users (id) on delete set null,

  created_at       timestamptz not null default now()
);

-- One open workspace per person, however many times they send the form.
create unique index if not exists uq_gut_check_intakes_contact on public.gut_check_intakes (crm_contact_id) where crm_contact_id is not null;
create index if not exists idx_gut_check_intakes_due on public.gut_check_intakes (build_after) where build_after is not null;
create index if not exists idx_gut_check_intakes_call on public.gut_check_intakes (call_at);
create index if not exists idx_gut_check_intakes_invitee on public.gut_check_intakes (invitee_uri);

alter table public.gut_check_intakes enable row level security;
revoke all on table public.gut_check_intakes from public, anon, authenticated;
grant select, insert, update, delete on table public.gut_check_intakes to service_role;

alter table public.operating_connections drop constraint if exists operating_connections_provider_check;
alter table public.operating_connections add constraint operating_connections_provider_check
  check (provider in ('clockify', 'jobber', 'housecallpro', 'gohighlevel'));
