import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { GET } from '@/app/api/lifting/today/route';

// MZY-524: the Today screen's planned-lift lookup. Fictional date and plan keys.

const DATE = '2031-05-06';
const get = (qs: string) =>
  GET(new Request(`http://localhost/api/lifting/today${qs}`));

async function cleanup() {
  await query(
    `DELETE FROM public.planned_sessions WHERE plan_key LIKE 'zz-lift-today:%'`,
  );
}
beforeAll(async () => {
  loadEnv();
  await cleanup();
  await query(
    `INSERT INTO public.planned_sessions (date, session_kind, description, target_session_type, start_time, start_time_priority, plan_key, status)
     VALUES ($1, 'lift', 'Lift A', 'gymA', '22:30', 'suggested', 'zz-lift-today:a', 'planned'),
            ($1, 'lift', 'Old lift', 'gymB', NULL, NULL, 'zz-lift-today:skipped', 'skipped'),
            ($1, 'run', 'Easy run', NULL, NULL, NULL, 'zz-lift-today:run', 'planned')`,
    [DATE],
  );
});
afterAll(async () => {
  await cleanup();
  await closeDbPool();
});

describe('GET /api/lifting/today', () => {
  it("returns only the day's planned, non-skipped lifts", async () => {
    const res = await get(`?date=${DATE}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      planned: {
        description: string;
        sessionType: string;
        startTime: string;
      }[];
    };
    expect(body.planned).toEqual([
      expect.objectContaining({
        description: 'Lift A',
        sessionType: 'gymA',
        startTime: '22:30',
      }),
    ]);
  });

  it('is empty on a day with no lift', async () => {
    const body = (await (await get('?date=2031-05-07')).json()) as {
      planned: unknown[];
    };
    expect(body.planned).toEqual([]);
  });

  it('rejects a missing or malformed date, naming the problem', async () => {
    for (const qs of ['', '?date=tomorrow', "?date=2031-05-06';DROP TABLE x"]) {
      const res = await get(qs);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe(
        'invalid query',
      );
    }
  });
});
