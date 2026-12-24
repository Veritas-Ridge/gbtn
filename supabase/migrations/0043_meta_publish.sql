-- ───────────────────────────────────────────────────────────────────────────
-- Phase 43: Meta publishing (Instagram + Facebook Page) for GBTN's own accounts.
--
-- Backs the `meta-publish` Edge Function. See
-- supabase/functions/meta-publish/README.md.
--
--   meta_posts         one row per post_key + platform; the unique constraint
--                      is what stops the same post going out twice
--   meta_token_checks  one row per daily token check; ok = false is the alert
--   meta-media         PUBLIC bucket. Meta fetches media by URL, so anything
--                      put here is readable by anyone who has the link. Never
--                      put client files in it.
--   meta-token-refresh daily pg_cron job
--
-- RLS is on with no policies: only the service role (the function) can read or
-- write either table. No secret appears in this file; this repo is PUBLIC.
--
-- Idempotent. Re-running is the recovery path.
--   node scripts/migrate.mjs supabase/migrations/0043_meta_publish.sql
-- ───────────────────────────────────────────────────────────────────────────

create table if not exists public.meta_posts (
  id                uuid primary key default gen_random_uuid(),
  post_key          text not null check (post_key ~ '^[A-Za-z0-9_-]{1,64}$'),
  platform          text not null check (platform in ('instagram', 'facebook')),
  media_type        text not null check (media_type in ('image', 'carousel', 'reel')),
  caption           text not null default '',
  media_urls        text[] not null default '{}',
  status            text not null default 'queued'
                      check (status in ('queued', 'publishing', 'published', 'failed')),
  ig_container_id   text,
  platform_post_id  text,
  permalink         text,
  error             text,
  created_at        timestamptz not null default now(),
  published_at      timestamptz,
  -- Set just before the one Meta call that makes a post live, cleared when Meta
  -- clearly refuses it. Still set on an unpublished row = "may be live, check".
  commit_started_at timestamptz,
  -- Held by the request working on this row, so two calls cannot publish at once.
  locked_until      timestamptz,
  constraint meta_posts_key_platform unique (post_key, platform)
);

create table if not exists public.meta_token_checks (
  id          uuid primary key default gen_random_uuid(),
  checked_at  timestamptz not null default now(),
  ok          boolean not null,
  action      text not null check (action in ('none', 'refreshed', 'failed')),
  expires_at  timestamptz,           -- null = Meta reports no expiry
  detail      text
);
create index if not exists idx_meta_token_checks_at
  on public.meta_token_checks (checked_at desc);

alter table public.meta_posts enable row level security;
alter table public.meta_token_checks enable row level security;
revoke all on public.meta_posts, public.meta_token_checks from anon, authenticated;
grant all on public.meta_posts, public.meta_token_checks to service_role;

-- Hand one row to one caller for five minutes. Returns the row, or nothing when
-- it is already published or another request holds it. A function rather than a
-- filtered PATCH because PostgREST re-applies the filter to the updated row, so
-- a PATCH that changes the column it filters on reports no match.
create or replace function public.meta_claim_post(p_post_key text, p_platform text)
returns setof public.meta_posts
language sql
set search_path = ''
as $$
  update public.meta_posts
     set status = 'publishing', locked_until = now() + interval '5 minutes'
   where post_key = p_post_key
     and platform = p_platform
     and (status in ('queued', 'failed')
          or (status = 'publishing' and (locked_until is null or locked_until < now())))
  returning *;
$$;
revoke all on function public.meta_claim_post(text, text) from public, anon, authenticated;
grant execute on function public.meta_claim_post(text, text) to service_role;

-- ── Media bucket ────────────────────────────────────────────────────────────
-- Public read by URL only. No storage.objects policy, so nobody but the service
-- role can list, upload or delete. The project-wide upload limit still applies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meta-media', 'meta-media', true, 314572800,
        array['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ── Daily token check ───────────────────────────────────────────────────────
-- Same DB-held bearer the other jobs use (app_config 'cron_secret'). The
-- function accepts it for /refresh-token only, never for publishing.
create or replace function public.run_meta_token_refresh()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_req_id bigint;
begin
  select value into v_secret from public.app_config where key = 'cron_secret';
  if v_secret is null then
    raise exception 'cron_secret not set in app_config';
  end if;
  select net.http_post(
    url := 'https://yvzrtwswvdlxwtqetiqs.supabase.co/functions/v1/meta-publish/refresh-token',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 60000
  ) into v_req_id;
  return v_req_id;
end;
$$;
revoke all on function public.run_meta_token_refresh() from public, anon, authenticated;

-- 11:20 UTC = 4:20 a.m. Arizona, clear of the other nightly jobs.
select cron.unschedule(jobid) from cron.job where jobname = 'meta-token-refresh';
select cron.schedule(
  'meta-token-refresh',
  '20 11 * * *',
  $$select public.run_meta_token_refresh()$$
);
