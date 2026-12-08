-- Nightly efficiency rollup. Runs at 01:00 UTC (06:30 IST) so the previous
-- UTC day is fully closed before the function rebuilds it.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'efficiency-cron-nightly';

SELECT cron.schedule(
  'efficiency-cron-nightly',
  '0 1 * * *',
  $$
  SELECT extensions.http_post(
    url := 'https://rhuleltvknirvidilfxw.supabase.co/functions/v1/efficiency-cron',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
