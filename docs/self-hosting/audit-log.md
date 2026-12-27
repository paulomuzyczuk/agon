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
- It only helps if the MCP server really connects as `mcp_reader`. That role ships
  **without a password**, and a connection from the host arrives through Docker's port
  forwarding (not as loopback), so Postgres demands a password and refuses it. To use
  it, give the role a password and put the login in `.env.local` (never commit it):

  ```bash
  docker compose --env-file .env.local exec -T db psql -U agon -d agon \
    -c "ALTER ROLE mcp_reader WITH PASSWORD '<a new password>'"
  # .env.local
  MCP_DATABASE_URL=postgresql://mcp_reader:<a new password>@127.0.0.1:5432/agon
  ```

  If `MCP_DATABASE_URL` is blank the server falls back to `DATABASE_URL` (the owner
  role) and nothing is logged.
