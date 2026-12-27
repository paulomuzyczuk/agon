-- MZY-639: the dbt marts could not be rebuilt and nothing could read them.
--
-- 20260723001000 meant the `analytics` schema to belong to dbt_writer, but on a
-- machine where the schema already existed (created by whoever first ran dbt, here
-- the app role) `CREATE SCHEMA IF NOT EXISTS ... AUTHORIZATION` was skipped, so
-- `dbt build` as dbt_writer failed with "permission denied for schema analytics"
-- and the marts stayed frozen. This migration is idempotent and EXPAND-only: on a
-- fresh install it changes nothing.
--
-- 1. analytics (schema and the derived objects in it) belongs to dbt_writer.
-- 2. dbt_writer may read the raw tables dbt's sources name. (Older grants gave it
--    more than that, including the OAuth token tables: tracked and fixed
--    separately in MZY-640.)
-- 3. The read-only consulting role mcp_reader may read the marts, now and for
--    every table dbt creates later.

DO $$
DECLARE
  r record;
  src text;
  sources text[] := ARRAY[
    'strava_best_efforts', 'run_best_efforts', 'runs', 'rides', 'daily_activity',
    'body_metrics', 'sleep_sessions', 'hrv_daily', 'run_relative_effort',
    'ride_relative_effort', 'ride_power_metrics', 'ride_power_curve',
    'run_fueling_balance', 'ride_fueling_balance', 'training_load_daily',
    'planned_sessions', 'race_predictions'
  ];
BEGIN
  EXECUTE 'ALTER SCHEMA analytics OWNER TO dbt_writer';

  FOR r IN
    SELECT c.relname, c.relkind
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'analytics'
       AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
       AND pg_get_userbyid(c.relowner) <> 'dbt_writer'
  LOOP
    EXECUTE format(
      'ALTER %s analytics.%I OWNER TO dbt_writer',
      CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW'
                     WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END,
      r.relname);
  END LOOP;

  FOREACH src IN ARRAY sources LOOP
    IF to_regclass(format('public.%I', src)) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT ON public.%I TO dbt_writer', src);
    END IF;
  END LOOP;
END
$$;

GRANT USAGE ON SCHEMA analytics TO mcp_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO mcp_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE dbt_writer IN SCHEMA analytics
  GRANT SELECT ON TABLES TO mcp_reader;
