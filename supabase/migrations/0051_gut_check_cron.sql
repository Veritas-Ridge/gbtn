-- Build Gut Check assessments on pg_cron, the driver that authenticates in
-- production (run_cron_endpoint sends the DB-held cron secret). Apply this only
-- after 0050 is run and the route is live.
--
--   gut-check   every 5 minutes: finishes any workspace or invite that didn't go
--               through, and builds the assessments that are due. It does nothing
--               when none are.
--
-- Retiring the route means unscheduling its job too: select cron.unschedule('gut-check');

select cron.unschedule(jobid) from cron.job where jobname = 'gut-check';
select cron.schedule('gut-check', '*/5 * * * *', $$select public.run_cron_endpoint('/api/cron/gut-check')$$);
