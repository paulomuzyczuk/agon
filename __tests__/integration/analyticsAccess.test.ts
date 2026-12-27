import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';

// MZY-639: the analytics schema belongs to dbt_writer (so `dbt build` can run as the
// least-privilege role) and the read-only consulting role can read, never write, it.

beforeAll(() => {
  loadEnv();
});
afterAll(async () => {
  await closeDbPool();
});

const one = async <T>(sql: string): Promise<T> =>
  (await query<{ v: T }>(sql)).rows[0]!.v;

it('analytics is owned by dbt_writer, with no object owned by anyone else', async () => {
  expect(
    await one<string>(
      `SELECT pg_get_userbyid(nspowner) AS v FROM pg_namespace WHERE nspname = 'analytics'`,
    ),
  ).toBe('dbt_writer');
  expect(
    await one<string>(
      `SELECT count(*)::text AS v FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'analytics' AND c.relkind IN ('r','p','v','m') AND pg_get_userbyid(c.relowner) <> 'dbt_writer'`,
    ),
  ).toBe('0');
});

it('mcp_reader can use and read analytics but not create or write in it', async () => {
  expect(
    await one<boolean>(
      `SELECT has_schema_privilege('mcp_reader','analytics','USAGE') AS v`,
    ),
  ).toBe(true);
  expect(
    await one<boolean>(
      `SELECT has_schema_privilege('mcp_reader','analytics','CREATE') AS v`,
    ),
  ).toBe(false);
  // tables dbt creates later are readable too (default privileges)
  expect(
    await one<number>(
      `SELECT count(*)::int AS v FROM pg_default_acl d JOIN pg_namespace n ON n.oid = d.defaclnamespace
        WHERE n.nspname = 'analytics' AND pg_get_userbyid(d.defaclrole) = 'dbt_writer' AND d.defaclacl::text LIKE '%mcp_reader=r/%'`,
    ),
  ).toBe(1);
});

it('dbt_writer reads the raw tables the dbt sources name', async () => {
  for (const t of ['sleep_sessions', 'hrv_daily', 'daily_activity', 'runs']) {
    expect(
      await one<boolean>(
        `SELECT has_table_privilege('dbt_writer','public.${t}','SELECT') AS v`,
      ),
    ).toBe(true);
  }
});
