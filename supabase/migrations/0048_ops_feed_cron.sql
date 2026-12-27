-- Pull Razzle every morning on pg_cron, the driver that authenticates in
-- production (run_cron_endpoint sends the DB-held cron secret). Apply this only
-- after the route is live and one Refresh now has worked.
--
--   ops-feed   12:37 UTC, 5:37 a.m. Arizona, before the office opens
--
-- Retiring the route means unscheduling its job too: select cron.unschedule('ops-feed');

select cron.unschedule(jobid) from cron.job where jobname = 'ops-feed';
select cron.schedule('ops-feed', '37 12 * * *', $$select public.run_cron_endpoint('/api/cron/ops-feed')$$);
