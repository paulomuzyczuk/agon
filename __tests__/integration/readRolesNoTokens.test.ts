import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';

// MZY-640: no read-only role may read a credential table. The migrations hand every
// NEW public table to mcp_reader by default, so a token table added later fails
// here until it is revoked.

const ROLES = ['mcp_reader', 'dbt_writer', 'lightdash_reader'];

beforeAll(() => {
  loadEnv();
});
afterAll(async () => {
  await closeDbPool();
});

it('no read role can read any public table named like a token or OAuth store', async () => {
  const tables = (
    await query<{ relname: string }>(
      `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p','v','m') AND relname ~* '(token|oauth)'`,
    )
  ).rows.map((r) => r.relname);
  expect(tables.length).toBeGreaterThan(0); // the guard is looking at something
  const exposed: string[] = [];
  for (const role of ROLES) {
    const exists = (
      await query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [role])
    ).rowCount;
    if (!exists) continue;
    for (const t of tables) {
      const { rows } = await query<{ ok: boolean }>(
        `SELECT has_table_privilege($1, $2, 'SELECT') AS ok`,
        [role, `public.${t}`],
      );
      if (rows[0]!.ok) exposed.push(`${role} -> ${t}`);
    }
  }
  expect(exposed).toEqual([]);
});

it('still lets mcp_reader read ordinary health tables', async () => {
  const { rows } = await query<{ ok: boolean }>(
    `SELECT has_table_privilege('mcp_reader', 'public.runs', 'SELECT') AS ok`,
  );
  expect(rows[0]!.ok).toBe(true);
});
