-- MZY-641: an audit trail of what an assistant asks the database.
--
-- mcp_reader is the role behind the MCP server's run_sql tool. Server-wide statement
-- logging would put every query of the app (and so health values) into the container
-- logs; this per-role setting logs ONLY what mcp_reader runs. It applies to new
-- sessions, needs no restart, and changes no data. Connection logging and log
-- rotation are set on the db container in docker-compose.yml.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_reader') THEN
    ALTER ROLE mcp_reader SET log_statement = 'all';
  END IF;
END
$$;
