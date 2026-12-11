-- ───────────────────────────────────────────────────────────────────────────
-- Contact form spam flag. lib/spam.ts scores every submission; a flagged one is
-- still saved here (so a false positive is never lost) but skips the email
-- alert and the CRM. spam_reason holds the signals that fired, e.g.
-- "seo pitch, contains a link"; NULL means it went through normally.
--
-- The app only writes this column for flagged rows and retries without it if
-- the column is missing, so this can be applied before or after the deploy.
-- ───────────────────────────────────────────────────────────────────────────

alter table public.contact_submissions
  add column if not exists spam_reason text;

comment on column public.contact_submissions.spam_reason is
  'Why lib/spam.ts flagged this submission as likely spam (no email, no CRM). NULL = treated as a real lead.';
