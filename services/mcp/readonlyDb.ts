import { Pool } from 'pg';
import { connectionNeedsSsl } from '../db';

// Read-only DB access for the MCP consulting layer. Isolated from services/db.ts
// on purpose: its own pool, its own connection string, and — crucially — every
// statement runs inside a `READ ONLY` transaction with a statement timeout. That
// makes writes impossible at the DB level regardless of the role's grants
// (defense in depth alongside the mcp_reader role), and caps runaway scans.

const STATEMENT_TIMEOUT_MS = 15_000;

let pool: Pool | null = null;

/**
 * The read-only connection string (MZY-641 / MZY-643), first match wins:
 *  1. MCP_DATABASE_URL, when set. An EMPTY one (the shipped .env files leave it
 *     blank) counts as unset: `??` would have kept the empty string.
 *  2. MCP_READER_PASSWORD, when set: DATABASE_URL with the user and password swapped
 *     for the least-privilege `mcp_reader` role. The host is kept, so the same single
 *     secret is right on the host (127.0.0.1) and inside the app container (`db`).
 *  3. DATABASE_URL (the owner role; the READ ONLY transaction is then the only guard).
 */
export function readConnectionString(
  env: Record<string, string | undefined> = process.env,
): string {
  const explicit = env.MCP_DATABASE_URL?.trim();
  if (explicit) return explicit;
  const base = env.DATABASE_URL?.trim();
  if (!base) {
    throw new Error(
      'mcp: MCP_DATABASE_URL or DATABASE_URL must be set for the consulting layer',
    );
  }
  const password = env.MCP_READER_PASSWORD?.trim();
  if (!password) return base;
  const url = new URL(base);
  url.username = 'mcp_reader';
  url.password = password;
  return url.toString();
}

function getPool(): Pool {
  if (pool) return pool;
  const url = readConnectionString();
  pool = new Pool({
    connectionString: url,
    ssl: connectionNeedsSsl(url) ? { rejectUnauthorized: false } : undefined,
    max: 4,
  });
  return pool;
}

export async function closeReadPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/**
 * Run a single read-only SELECT/CTE and return its rows. Enforced read-only via
 * a `READ ONLY` transaction; a per-statement timeout bounds cost. Callers must
 * pass a single statement (the SQL tool validates this upstream).
 */
export async function readQuery<Row = Record<string, unknown>>(
  sql: string,
  params?: readonly unknown[],
): Promise<Row[]> {
  const client = await getPool().connect();
  try {
    await client.query('START TRANSACTION READ ONLY');
    await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
    const res = await client.query(sql, params as unknown[]);
    await client.query('COMMIT');
    return res.rows as Row[];
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
