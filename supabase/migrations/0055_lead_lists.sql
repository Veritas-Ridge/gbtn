-- Lead lists from a connected CRM, and the match between leads and Jobber quotes.
--
-- operating_lists (0054) took Jobber only. This lets it hold a CRM row as well,
-- under the same rules: a row is an admin's permission, turning it off deletes it,
-- and only the service role can reach it.
--
-- Emails and phone numbers are compared while a read runs and are never stored.
--
-- Additive and safe to run again. Needs 0054. Until it's run, turning the lead
-- lists on says so and changes nothing.
--   node scripts/migrate.mjs supabase/migrations/0055_lead_lists.sql

alter table public.operating_lists drop constraint if exists operating_lists_provider_check;
alter table public.operating_lists add constraint operating_lists_provider_check
  check (provider in ('jobber', 'gohighlevel'));
