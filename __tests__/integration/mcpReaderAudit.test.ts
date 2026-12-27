import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';

// MZY-641: every statement of the read-only MCP role is logged (per-role setting, so the
// app's own queries, and the health values in them, stay out of the logs).

beforeAll(() => {
  loadEnv();
});
afterAll(async () => {
  await closeDbPool();
});

it('mcp_reader logs all its statements and no other role is configured to', async () => {
  const { rows } = await query<{ rolname: string; rolconfig: string[] | null }>(
    `SELECT rolname, rolconfig FROM pg_roles WHERE rolname IN ('mcp_reader','dbt_writer','lightdash_reader')`,
  );
  const cfg = (name: string) =>
    rows.find((r) => r.rolname === name)?.rolconfig ?? [];
  expect(cfg('mcp_reader')).toContain('log_statement=all');
  expect(cfg('dbt_writer').join()).not.toMatch(/log_statement/);
  expect(cfg('lightdash_reader').join()).not.toMatch(/log_statement/);
});
