-- ───────────────────────────────────────────────────────────────────────────
-- AI bridge — notify Ledger when a new capture lands.
--
-- After each INSERT into ai_bridge.conversation_captures, POST a slim JSON
-- body (id, source, author, title, summary ≤ 1,500 chars) to Ledger's webhook
-- routine through pg_net. The transcript and raw_payload are never sent;
-- Ledger pulls a transcript by id only when it needs one.
--
-- Loop guard: rows written by Grok's own bots (ledger, floor_daddy_os, grok)
-- do not fire, so a Grok reply cannot wake Grok again.
--
-- The URL and the bearer key both live in Supabase Vault, not in this file
-- (this repo is public):
--   ai_bridge_webhook_url   the routine's webhook URL
--   ai_bridge_webhook_key   the routine's webhook key
-- If either is missing the trigger does nothing. Any error is downgraded to a
-- WARNING so a webhook problem can never block an insert. pg_net is async:
-- delivery results land in net._http_response, not here.
--
-- Re-running is the recovery path (no migration ledger). No begin/commit.
-- Apply with:
--   node scripts/migrate.mjs supabase/migrations/0041_ai_bridge_capture_webhook.sql
-- only when you choose to. Do not run it as part of a deploy.
-- ───────────────────────────────────────────────────────────────────────────

create or replace function ai_bridge.notify_new_capture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'ai_bridge_webhook_url' limit 1;
  select decrypted_secret into v_key
    from vault.decrypted_secrets where name = 'ai_bridge_webhook_key' limit 1;
  if coalesce(v_url, '') = '' or coalesce(v_key, '') = '' then
    return new;
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'id',      new.id,
      'source',  new.source,
      'author',  new.created_by_agent,
      'title',   new.title,
      'summary', left(new.summary, 1500)
    ),
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'ai_bridge webhook skipped: %', sqlerrm;
  return new;
end;
$$;

revoke all on function ai_bridge.notify_new_capture() from public, anon, authenticated;

drop trigger if exists conversation_captures_notify on ai_bridge.conversation_captures;
create trigger conversation_captures_notify
  after insert on ai_bridge.conversation_captures
  for each row
  when (
    coalesce(new.created_by_agent, '') not in ('ledger', 'floor_daddy_os', 'grok')
    and coalesce(new.source, '') not in ('ledger', 'floor_daddy_os', 'grok')
  )
  execute function ai_bridge.notify_new_capture();
