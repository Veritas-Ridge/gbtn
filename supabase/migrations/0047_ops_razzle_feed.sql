-- Ops Reports and the Operational Levers read Razzle, the client's own app,
-- instead of an RFMS export somebody has to remember to upload.
--
-- The feed never touches ops_order_lines. Razzle's lines land in their own table
-- and ops_feeds.mode says which of the two the reports read. So the upload stays
-- whole as the backup, and going back is one word in one row, not a reload.
--
-- A pull writes a new run, and only when every page has arrived does ops_feeds
-- point at it. That single update is the switch, so a report never reads half a
-- pull, and a failed pull leaves the last good one showing. The run before stays
-- one more cycle for a page that was already reading it.
--
-- Both tables hold client data and have RLS on with no policy at all: only the
-- service role reads or writes them, behind the page's ops capability.
--
-- Safe to run again. Nothing changes for anyone until a key is saved and an
-- admin switches the reports over.

create table if not exists public.ops_feeds (
  client_id            uuid primary key references public.clients (id) on delete cascade,
  mode                 text not null default 'preview' check (mode in ('preview', 'live')),
  current_run          uuid,
  previous_run         uuid,
  running_since        timestamptz,
  last_attempt_at      timestamptz,
  last_success_at      timestamptz,
  last_error           text,
  order_count          int,
  line_count           int,
  warnings             jsonb not null default '[]'::jsonb,
  -- Razzle's monthly scorecard figures, for the levers.
  funnel               jsonb,
  funnel_at            timestamptz,
  created_at           timestamptz not null default now()
);
alter table public.ops_feeds enable row level security;

create table if not exists public.ops_feed_lines (
  id           bigint generated always as identity primary key,
  client_id    uuid not null references public.clients (id) on delete cascade,
  run_id       uuid not null,
  invoice_num  text not null,
  line_num     int  not null,
  line_status  rfms_line_status not null,
  pc           text,
  line_class   ops_line_class not null default 'other',
  cust_name    text,
  ship_city    text,
  ship_state   text,
  salesperson  text,
  job_type     text,
  order_date   date,
  install_date date,
  est_del_date date,
  measure_date date,
  style_item   text,
  color_desc   text,
  supplier     text,
  uom          text,
  qty          numeric(14, 2),
  line_total   numeric(14, 2),
  unique (client_id, run_id, invoice_num, line_num)
);
alter table public.ops_feed_lines enable row level security;

revoke all on public.ops_feeds, public.ops_feed_lines from anon, authenticated;
grant select, insert, update, delete on public.ops_feeds, public.ops_feed_lines to service_role;

-- The upload beside Razzle, over the days both cover, so the switch is made on
-- numbers. Orders are matched by CG.
create or replace function public.ops_feed_compare(p_client uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with feed as (
    select invoice_num, min(order_date) as d, sum(line_total) as total, count(*) as lines,
           bool_or(job_type = 'CANCELED ORDER') as canceled
      from ops_feed_lines l
     where client_id = p_client
       and run_id = (select current_run from ops_feeds where client_id = p_client)
     group by 1
  ),
  up as (
    select invoice_num, min(order_date) as d, sum(line_total) as total, count(*) as lines,
           bool_or(job_type = 'CANCELED ORDER') as canceled
      from ops_order_lines
     where client_id = p_client
     group by 1
  ),
  span as (
    select greatest((select min(d) from feed where d >= (select min(d) from up)),
                    (select min(d) from up)) as lo,
           least((select max(d) from feed), (select max(d) from up)) as hi
  ),
  f as (select feed.* from feed, span where feed.d between span.lo and span.hi),
  u as (select up.* from up, span where up.d between span.lo and span.hi),
  j as (
    select f.invoice_num as fi, u.invoice_num as ui, f.total as ft, u.total as ut
      from f full join u on u.invoice_num = f.invoice_num
  )
  select jsonb_build_object(
    'from', (select lo from span),
    'to',   (select hi from span),
    'upload', (select jsonb_build_object('orders', count(*), 'lines', coalesce(sum(lines), 0),
                 'value', coalesce(sum(total), 0), 'canceled', count(*) filter (where canceled)) from u),
    'razzle', (select jsonb_build_object('orders', count(*), 'lines', coalesce(sum(lines), 0),
                 'value', coalesce(sum(total), 0), 'canceled', count(*) filter (where canceled)) from f),
    'only_upload', (select count(*) from j where fi is null),
    'only_razzle', (select count(*) from j where ui is null),
    'same_total',  (select count(*) from j where fi is not null and ui is not null and abs(coalesce(ft, 0) - coalesce(ut, 0)) <= 1),
    'other_total', (select count(*) from j where fi is not null and ui is not null and abs(coalesce(ft, 0) - coalesce(ut, 0)) > 1)
  );
$$;
revoke all on function public.ops_feed_compare(uuid) from public, anon, authenticated;
grant execute on function public.ops_feed_compare(uuid) to service_role;

-- Floor Daddy is the one client with a Razzle to read.
insert into public.ops_feeds (client_id)
select id from public.clients where slug = 'floor-daddy'
on conflict (client_id) do nothing;
