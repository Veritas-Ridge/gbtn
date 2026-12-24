-- ───────────────────────────────────────────────────────────────────────────
-- 0045_crm_bookings.sql — calls booked on Calendly, inside the CRM
--
-- One row per Calendly booking, keyed on the URI Calendly gives it. A
-- reschedule arrives as a cancelled booking plus a new one, so both rows point
-- at the same meeting on the timeline.
--
-- crm_ingest_booking() does all of the work in one transaction. Calendly
-- retries failed deliveries and may send them out of order, so a delivery has
-- to land whole or not at all, and repeats have to change nothing.
--
-- Additive and idempotent: re-running is the recovery path. No existing table
-- or policy is changed. Needs 0043_crm_run_the_firm (archived companies).
--   node scripts/migrate.mjs supabase/migrations/0045_crm_bookings.sql
-- ───────────────────────────────────────────────────────────────────────────

create table if not exists public.crm_bookings (
  id            uuid primary key default gen_random_uuid(),
  invitee_uri   text not null unique,
  contact_id    uuid references public.crm_contacts (id)     on delete cascade,
  deal_id       uuid references public.crm_deals (id)        on delete set null,
  activity_id   bigint references public.crm_activities (id) on delete set null,
  status        text not null check (status in ('scheduled','cancelled','rescheduled')),
  starts_at     timestamptz,
  ends_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_crm_bookings_contact on public.crm_bookings (contact_id);
create index if not exists idx_crm_bookings_deal on public.crm_bookings (deal_id);
create index if not exists idx_crm_bookings_activity on public.crm_bookings (activity_id);

drop trigger if exists trg_crm_bookings_touch on public.crm_bookings;
create trigger trg_crm_bookings_touch before update on public.crm_bookings
  for each row execute function public.crm_touch_updated_at();

-- Staff read. Writes go through the service role only.
alter table public.crm_bookings enable row level security;
revoke all on table public.crm_bookings from public, anon, authenticated;
grant select on table public.crm_bookings to authenticated;
grant select, insert, update, delete on table public.crm_bookings to service_role;
drop policy if exists crm_bookings_staff_read on public.crm_bookings;
create policy crm_bookings_staff_read on public.crm_bookings
  for select using (public.is_staff());

-- Returns what happened: created | moved | cancelled | noted | duplicate | ignored
create or replace function public.crm_ingest_booking(p jsonb)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_uri      text := p->>'invitee_uri';
  v_old_uri  text := nullif(p->>'old_invitee_uri', '');
  v_status   text := p->>'status';
  v_email    text := lower(trim(p->>'email'));
  v_company  text := nullif(trim(coalesce(p->>'company', '')), '');
  v_meta     jsonb := coalesce(p->'meta', '{}'::jsonb);
  v_row      public.crm_bookings%rowtype;
  v_old      public.crm_bookings%rowtype;
  v_contact  public.crm_contacts%rowtype;
  v_company_id  uuid;
  v_deal_id     uuid;
  v_activity_id bigint;
  v_owner       uuid;
  v_customer    boolean;
begin
  if coalesce(v_uri, '') = '' or coalesce(v_email, '') = ''
     or coalesce(v_status, '') not in ('scheduled','cancelled','rescheduled') then
    raise exception 'crm_ingest_booking: incomplete booking';
  end if;

  -- One at a time. Bookings are rare, and the two halves of a reschedule can
  -- arrive in the same instant.
  perform pg_advisory_xact_lock(hashtext('crm_ingest_booking'));

  select * into v_row from public.crm_bookings where invitee_uri = v_uri;

  -- The old half of a reschedule. The new booking moves the meeting; this row
  -- only makes sure the old one can't come back.
  if v_status = 'rescheduled' then
    if v_row.id is null then
      insert into public.crm_bookings (invitee_uri, status) values (v_uri, 'rescheduled');
    elsif v_row.status = 'scheduled' then
      update public.crm_bookings set status = 'rescheduled' where id = v_row.id;
    else
      return 'duplicate';
    end if;
    return 'noted';
  end if;

  if v_row.id is not null then
    -- A repeat, or a booking that arrived after its own cancellation.
    if v_status = 'scheduled' or v_row.status <> 'scheduled' then
      return 'duplicate';
    end if;
    update public.crm_bookings set status = 'cancelled' where id = v_row.id;
    update public.crm_activities
       set subject = p->>'subject', body = p->>'body', meta = meta || v_meta
     where id = v_row.activity_id;
    return 'cancelled';
  end if;

  -- A cancellation for a call booked before Calendly was connected.
  if v_status = 'cancelled' and not coalesce((p->>'create_if_missing')::boolean, true) then
    return 'ignored';
  end if;

  if v_old_uri is not null then
    select * into v_old from public.crm_bookings where invitee_uri = v_old_uri;
    if v_old.id is null then
      insert into public.crm_bookings (invitee_uri, status) values (v_old_uri, 'rescheduled');
    elsif v_old.status = 'scheduled' then
      update public.crm_bookings set status = 'rescheduled' where id = v_old.id;
    end if;

    if v_old.activity_id is not null then
      update public.crm_activities
         set subject = p->>'subject', body = p->>'body', meta = meta || v_meta
       where id = v_old.activity_id;
      insert into public.crm_bookings
        (invitee_uri, contact_id, deal_id, activity_id, status, starts_at, ends_at)
      values
        (v_uri, v_old.contact_id, v_old.deal_id, v_old.activity_id, v_status,
         (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz);
      return 'moved';
    end if;
  end if;

  -- Whoever connected Calendly owns what it creates, while they have a login.
  -- Read from profiles: the service role can't read auth.users.
  select id into v_owner from public.profiles where id = nullif(p->>'owner', '')::uuid;

  select * into v_contact from public.crm_contacts where lower(email) = v_email limit 1;

  v_company_id := v_contact.company_id;
  if v_company_id is null and v_company is not null then
    select id into v_company_id from public.crm_companies
     where lower(name) = lower(v_company) order by created_at limit 1;
    if v_company_id is null then
      insert into public.crm_companies (name, source, owner)
      values (v_company, 'calendly', v_owner) returning id into v_company_id;
    end if;
  end if;

  if v_contact.id is null then
    insert into public.crm_contacts
      (first_name, last_name, email, phone, company_id, lifecycle_stage, source, owner, notes)
    values
      (nullif(p->>'first_name', ''), nullif(p->>'last_name', ''), v_email, nullif(p->>'phone', ''),
       v_company_id, 'lead', 'calendly', v_owner, p->>'body')
    returning * into v_contact;
  else
    update public.crm_contacts
       set company_id = coalesce(company_id, v_company_id),
           phone = coalesce(nullif(phone, ''), nullif(p->>'phone', ''))
     where id = v_contact.id;
  end if;

  -- Their own open deal first, then one at their company.
  select id into v_deal_id from public.crm_deals
   where status = 'open'
     and (contact_id = v_contact.id or company_id = v_company_id)
   order by (contact_id = v_contact.id) desc nulls last, updated_at desc
   limit 1;

  if v_deal_id is null then
    v_customer := v_contact.lifecycle_stage = 'customer'
      or exists (select 1 from public.crm_deals
                  where status = 'won'
                    and (contact_id = v_contact.id or company_id = v_company_id))
      or exists (select 1 from public.crm_companies
                  where id = v_company_id and client_id is not null);
    if not v_customer then
      insert into public.crm_deals (title, contact_id, company_id, stage_id, owner, custom)
      values (
        coalesce((select name from public.crm_companies where id = v_company_id),
                 nullif(trim(concat_ws(' ', v_contact.first_name, v_contact.last_name)), ''),
                 v_email),
        v_contact.id, v_company_id,
        (select id from public.crm_stages where not is_won and not is_lost order by position limit 1),
        v_owner, jsonb_build_object('source', 'calendly'))
      returning id into v_deal_id;
      -- An archived company can't have an open deal, so this one is live again.
      update public.crm_companies set archived_at = null, archived_by = null
       where id = v_company_id and archived_at is not null;
    end if;
  end if;

  -- Dated when they booked, not when the call is: a future date here would
  -- mark the contact as already spoken to. The call's own time is in the
  -- subject and on the booking.
  insert into public.crm_activities
    (contact_id, company_id, deal_id, type, direction, subject, body, meta, occurred_at)
  values
    (v_contact.id, v_company_id, v_deal_id, 'meeting', 'inbound', p->>'subject', p->>'body', v_meta,
     least(now(), coalesce((p->>'booked_at')::timestamptz, now())))
  returning id into v_activity_id;

  insert into public.crm_bookings
    (invitee_uri, contact_id, deal_id, activity_id, status, starts_at, ends_at)
  values
    (v_uri, v_contact.id, v_deal_id, v_activity_id, v_status,
     (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz);
  return 'created';
end $$;

-- Supabase grants new functions to the browser roles by default.
revoke all on function public.crm_ingest_booking(jsonb) from public, anon, authenticated;
grant execute on function public.crm_ingest_booking(jsonb) to service_role;
