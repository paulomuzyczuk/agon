-- MZY-640: the read-only roles could read the OAuth token tables.
--
-- 20260730000000 revoked mcp_reader from two token tables, but its blanket
-- `GRANT SELECT ON ALL TABLES` (and the default privilege that hands every new
-- table to the role) was repeated later, and the Fitbit and Strava token tables
-- were never revoked. mcp_reader is the role behind the MCP server's run_sql
-- tool, so any connected assistant could read refresh tokens for the athlete's
-- Google, Fitbit and Strava accounts. EXPAND-only (it only removes privileges);
-- idempotent; matches by name so a token table added later is covered the next
-- time this is re-run (and the integration test fails first).

DO $$
DECLARE
  t record;
  role_name text;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace
       AND c.relkind IN ('r', 'p', 'v', 'm')
       AND c.relname ~* '(token|oauth)'
  LOOP
    FOREACH role_name IN ARRAY ARRAY['mcp_reader', 'dbt_writer', 'lightdash_reader'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM %I', t.relname, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;
