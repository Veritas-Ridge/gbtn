-- ───────────────────────────────────────────────────────────────────────────
-- Phase 50: Instagram and Facebook stories for the `meta-publish` function.
--
-- Run this BEFORE deploying the function version that knows about stories. The
-- version already live keeps working with it: it never reads or writes the new
-- columns.
--
--   media_type       also accepts 'story'
--   is_ai_generated  whether the story asks Meta for its AI label, kept so a
--                    retry sends the same answer
--   fb_media_id      the photo or video uploaded for a Facebook story, saved
--                    before the publish call so a retry does not upload again
--
-- meta_claim_post needs no change: it never looks at media_type, and it returns
-- the whole row, new columns included.
--
-- Idempotent. Re-running is the recovery path.
--   node scripts/migrate.mjs supabase/migrations/0050_meta_stories.sql
-- ───────────────────────────────────────────────────────────────────────────

alter table public.meta_posts drop constraint if exists meta_posts_media_type_check;
alter table public.meta_posts add constraint meta_posts_media_type_check
  check (media_type in ('image', 'carousel', 'reel', 'story'));

alter table public.meta_posts add column if not exists is_ai_generated boolean not null default false;
alter table public.meta_posts add column if not exists fb_media_id text;

-- Tell the REST API about the new columns now rather than at its next refresh.
notify pgrst, 'reload schema';
