# Audit log: what an assistant asked the database

The MCP server (`pnpm mcp`) lets a connected assistant run read-only SQL through the
`mcp_reader` role. Every statement that role runs is written to the Postgres log,
with the role name on the line, so you can see afterwards what was asked.

## What is logged

- **Statements of `mcp_reader` only** (`ALTER ROLE mcp_reader SET log_statement = 'all'`,
  migration `20261228030000`). The app's own queries are not logged.
- **Every connection and disconnection**, with the role and database
  (`log_connections`, `log_disconnections`, `log_line_prefix` in `docker-compose.yml`).
  These settings apply when the db container is recreated
  (`docker compose up -d db`: a few seconds without a database).

## Read it

```bash
docker logs agon-db-1 2>&1 | grep 'mcp_reader@' | tail -50
docker logs agon-db-1 --since 24h 2>&1 | grep -c 'mcp_reader@.*statement:'
```

## Things to know

- A statement the assistant ran can contain your own health values (a literal in a
  WHERE clause). Keep the logs on the machine; do not paste them into issues.
- Docker keeps at most 5 files of 10 MB for the db container, so old lines disappear.
  Copy them elsewhere first if you need a longer record.
- It only helps if the MCP server and Ask Agon really connect as `mcp_reader`. That
  role ships **without a password**, and a connection from the host arrives through
  Docker's port forwarding (not as loopback), so Postgres demands a password. Set one
  and put it in `.env.local` (never commit it); the app derives the login from
  `DATABASE_URL`, so the host is right both on the host and inside the container:

  ```bash
  P=$(openssl rand -hex 24)
  docker compose --env-file .env.local exec -T db psql -U agon -d agon <<SQL
  ALTER ROLE mcp_reader WITH PASSWORD '$P';
  SQL
  echo "MCP_READER_PASSWORD=$P" >> .env.local   # then restart the app and the MCP server
  ```

  If `MCP_READER_PASSWORD` and `MCP_DATABASE_URL` are both blank the server falls back
  to `DATABASE_URL` (the owner role) and nothing is logged.
