import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { wellnessRows, wellnessSummary } from '@/services/mcp/curatedWellness';
import { SEMANTIC_CATALOG } from '@/lib/semanticCatalog.generated';

// MZY-638: Google Health sleep rows have is_main_sleep = NULL. The wellness
// summary joined on `is_main_sleep`, so sleep never showed up at all. Day-level
// sleep is the SUM of the day's sessions (same rule as dbt's stg_sleep_daily).

const DAY = '2031-05-05';

beforeAll(() => {
  loadEnv();
});
afterAll(async () => {
  await query(`DELETE FROM public.sleep_sessions WHERE date = $1`, [DAY]);
  await query(`DELETE FROM public.daily_activity WHERE date = $1`, [DAY]);
  await closeReadPool();
  await closeDbPool();
});

it('shows summed sleep for a day whose sessions have no main-sleep flag', async () => {
  await query(`DELETE FROM public.sleep_sessions WHERE date = $1`, [DAY]);
  await query(`DELETE FROM public.daily_activity WHERE date = $1`, [DAY]);
  await query(
    `INSERT INTO public.daily_activity (date, source, steps) VALUES ($1, 'manual', 4321)`,
    [DAY],
  );
  await query(
    `INSERT INTO public.sleep_sessions (date, source, is_main_sleep, minutes_asleep, time_in_bed)
     VALUES ($1, 'manual', NULL, 420, 460), ($1, 'manual', NULL, 30, 40)`,
    [DAY],
  );
  const out = await wellnessSummary(DAY);
  const row = out.split('\n').find((l) => l.includes(DAY))!;
  expect(row).toContain('4321');
  expect(row).toContain('| 450 |'); // 420 + 30 minutes asleep
  expect(row).toContain('| 90 |'); // 100 * 450 / 500
});

it('returns exactly the columns the dbt catalog describes (plus steps), so labels and units cannot drift', async () => {
  const [row] = await wellnessRows(DAY, 1);
  const expected = [
    ...Object.keys(SEMANTIC_CATALOG.fct_wellness_daily.columns),
    'steps',
  ].sort();
  expect(Object.keys(row!).sort()).toEqual(expected);
});
