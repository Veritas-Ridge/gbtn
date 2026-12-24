-- Schedule the two Acquire syncs on pg_cron, the driver that authenticates in
-- production (run_cron_endpoint sends the DB-held cron secret). Apply this only
-- after the routes are live. Both do nothing until someone connects.
--
--   mail-sync   every 10 minutes: email subjects and meetings with CRM contacts
--   firm-sync   11:00 UTC, 4 a.m. Arizona: GBTN's own QuickBooks invoices
--
-- Retiring a route means unscheduling its job too: select cron.unschedule('<name>');

select cron.unschedule(jobid) from cron.job where jobname in ('mail-sync', 'firm-sync');
select cron.schedule('mail-sync', '*/10 * * * *', $$select public.run_cron_endpoint('/api/cron/mail-sync')$$);
select cron.schedule('firm-sync', '0 11 * * *',   $$select public.run_cron_endpoint('/api/cron/firm-sync')$$);
