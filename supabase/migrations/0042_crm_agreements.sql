-- ───────────────────────────────────────────────────────────────────────────
-- Phase 42: Acquire agreements. Company ↔ client link, deal terms, reusable
-- MSA/SOW wording, and one agreement packet per deal.
--
-- This repo is PUBLIC. No agreement wording, client name, fee or term belongs
-- in this file. Wording lives in crm_agreement_templates rows, written from
-- the app (Acquire → Agreements → Standard wording).
--
-- Reads: GBTN staff through RLS. Writes: service role only, behind
-- assertStaff()/assertAdmin() in lib/crm/agreement-actions.ts. There are
-- deliberately no insert/update/delete policies on the two new tables, so an
-- employee session cannot mark a packet sent or signed through PostgREST.
--
-- The signature tables and functions (0031/0032) are not touched. A packet
-- only points at the envelope that carries it.
--
-- Additive and idempotent: re-running is the recovery path.
--   node scripts/migrate.mjs supabase/migrations/0042_crm_agreements.sql
-- ───────────────────────────────────────────────────────────────────────────

-- ── 1. One company, one client workspace ────────────────────────────────────
alter table public.crm_companies
  add column if not exists legal_name  text,
  add column if not exists entity_type text,
  add column if not exists client_id   uuid references public.clients (id) on delete set null;

comment on column public.crm_companies.entity_type is
  'As written in a contract, article included. Example: an Arizona limited liability company.';

create unique index if not exists uq_crm_companies_client
  on public.crm_companies (client_id) where client_id is not null;

alter table public.client_contacts
  add column if not exists crm_contact_id uuid references public.crm_contacts (id) on delete set null;
create index if not exists idx_client_contacts_crm_contact
  on public.client_contacts (crm_contact_id) where crm_contact_id is not null;

-- ── 2. Deal terms that feed the agreement ───────────────────────────────────
alter table public.crm_deals
  add column if not exists offer_rung  text,
  add column if not exists start_date  date,
  add column if not exists term_days   int;

alter table public.crm_deals drop constraint if exists crm_deals_offer_rung_check;
alter table public.crm_deals add constraint crm_deals_offer_rung_check
  check (offer_rung is null or offer_rung in ('diagnose','install','institutionalize'));
alter table public.crm_deals drop constraint if exists crm_deals_term_days_check;
alter table public.crm_deals add constraint crm_deals_term_days_check
  check (term_days is null or term_days between 1 and 3650);

-- ── 3. The signature stage ──────────────────────────────────────────────────
-- Code finds the stage by flag, never by name, so it can be renamed later.
alter table public.crm_stages
  add column if not exists is_signature boolean not null default false;

update public.crm_stages
   set name = 'Out for signature', is_signature = true
 where name = 'Negotiation'
   and not exists (select 1 from public.crm_stages where is_signature or name = 'Out for signature');

create unique index if not exists uq_crm_stages_signature
  on public.crm_stages (is_signature) where is_signature;

-- ── 4. Standard wording, versioned ──────────────────────────────────────────
create table if not exists public.crm_agreement_templates (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null,
  version     int  not null,
  body        jsonb not null,
  note        text,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.crm_agreement_templates drop constraint if exists crm_agreement_templates_kind_check;
alter table public.crm_agreement_templates add constraint crm_agreement_templates_kind_check
  check (kind in ('msa','sow'));
create unique index if not exists uq_crm_agreement_templates_version
  on public.crm_agreement_templates (kind, version);

comment on table public.crm_agreement_templates is
  'Append only: the highest version per kind is current; older versions stay so a packet can be compared with the wording it started from.';

-- ── 5. Agreement packets ────────────────────────────────────────────────────
create table if not exists public.crm_agreements (
  id               uuid primary key default gen_random_uuid(),
  deal_id          uuid not null references public.crm_deals (id) on delete restrict,
  company_id       uuid not null references public.crm_companies (id) on delete restrict,
  kind             text not null default 'msa_sow',
  status           text not null default 'draft',
  revision         int  not null default 1,
  sow_number       int,
  parent_id        uuid references public.crm_agreements (id) on delete restrict,
  msa_template_id  uuid references public.crm_agreement_templates (id) on delete restrict,
  sow_template_id  uuid references public.crm_agreement_templates (id) on delete restrict,
  advisor          jsonb not null default '{}'::jsonb,
  details          jsonb not null default '{}'::jsonb,
  msa              jsonb,
  sow              jsonb,
  client_id        uuid references public.clients (id) on delete restrict,
  engagement_id    uuid references public.engagements (id) on delete set null,
  document_id      uuid references public.documents (id) on delete set null,
  envelope_id      uuid references public.signature_envelope (id) on delete set null,
  created_by       uuid references auth.users (id) on delete set null,
  updated_by       uuid references auth.users (id) on delete set null,
  sent_by          uuid references auth.users (id) on delete set null,
  sent_at          timestamptz,
  signed_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.crm_agreements drop constraint if exists crm_agreements_kind_check;
alter table public.crm_agreements add constraint crm_agreements_kind_check
  check (kind in ('msa_sow','msa','sow'));
alter table public.crm_agreements drop constraint if exists crm_agreements_status_check;
alter table public.crm_agreements add constraint crm_agreements_status_check
  check (status in ('draft','review','sending','sent','signed'));
alter table public.crm_agreements drop constraint if exists crm_agreements_shape_check;
alter table public.crm_agreements add constraint crm_agreements_shape_check
  check ((kind = 'sow' or msa is not null) and (kind = 'msa' or (sow is not null and sow_number >= 1)));

create unique index if not exists uq_crm_agreements_deal     on public.crm_agreements (deal_id);
create unique index if not exists uq_crm_agreements_envelope on public.crm_agreements (envelope_id) where envelope_id is not null;
create index if not exists idx_crm_agreements_company        on public.crm_agreements (company_id);
create index if not exists idx_crm_agreements_status         on public.crm_agreements (status);

drop trigger if exists trg_crm_agreements_touch on public.crm_agreements;
create trigger trg_crm_agreements_touch before update on public.crm_agreements
  for each row execute function public.crm_touch_updated_at();

-- ── 6. Access ───────────────────────────────────────────────────────────────
alter table public.crm_agreement_templates enable row level security;
alter table public.crm_agreements          enable row level security;

revoke all on table public.crm_agreement_templates, public.crm_agreements from public, anon, authenticated;
grant select on table public.crm_agreement_templates, public.crm_agreements to authenticated;
grant select, insert, update, delete on table public.crm_agreement_templates, public.crm_agreements to service_role;

drop policy if exists crm_agreement_templates_staff_read on public.crm_agreement_templates;
create policy crm_agreement_templates_staff_read on public.crm_agreement_templates
  for select using (public.is_staff());
drop policy if exists crm_agreements_staff_read on public.crm_agreements;
create policy crm_agreements_staff_read on public.crm_agreements
  for select using (public.is_staff());

-- ── 7. Turn on SOW signing ──────────────────────────────────────────────────
-- Copies the live MSA row's settings and consent (already generic: it names the
-- document by title). Never overwrites a sow row that exists.
insert into public.esign_document_type
  (document_type, label, esign_enabled, require_sms_otp, activates_engagement,
   allowed_content_types, consent_text, checkbox_text, expiry_days, notify_emails,
   sealing_mode, max_recipients, allow_typed_signature, allow_outside_signers,
   consent_text_outside, consent_text_staff)
select 'sow', 'Statement of Work', true, m.require_sms_otp, true,
       m.allowed_content_types, m.consent_text, m.checkbox_text, m.expiry_days, m.notify_emails,
       m.sealing_mode, m.max_recipients, m.allow_typed_signature, m.allow_outside_signers,
       m.consent_text_outside, m.consent_text_staff
  from public.esign_document_type m
 where m.document_type = 'msa'
on conflict (document_type) do nothing;
