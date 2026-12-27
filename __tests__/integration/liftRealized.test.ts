import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { reconcileRealized } from '@/services/calendarRealized';

// MZY-529: a logged lifting session ticks its planned lift (✅ via the outcome),
// an unlogged one after tracking began is ❌, physio is never a lift, and the
// job is idempotent. Fictional dates (2031) and keys.

const TZ = 'Europe/Madrid';
const window = { fromISO: '2031-06-01', toISO: '2031-06-20', timeZone: TZ };

async function cleanup() {
  await query(
    `DELETE FROM public.lifting_sessions WHERE date BETWEEN '2031-06-01' AND '2031-06-30'`,
  );
  await query(
    `DELETE FROM public.planned_sessions WHERE plan_key LIKE 'zz-lift-real:%'`,
  );
}
async function planned(key: string, date: string): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.planned_sessions (date, session_kind, description, target_session_type, plan_key, gcal_event_id, status)
     VALUES ($1, 'lift', $2, 'gymA', $3, $4, 'synced') RETURNING id`,
    [date, `Lift ${key}`, `zz-lift-real:${key}`, `zz-evt-${key}`],
  );
  return rows[0]!.id;
}
const outcomeOf = async (id: string) =>
  (
    await query<{
      outcome: {
        status: string;
        actualDurationMin?: number;
        actualStart?: string;
      } | null;
      status: string;
    }>(`SELECT outcome, status FROM public.planned_sessions WHERE id = $1`, [
      id,
    ])
  ).rows[0]!;

beforeAll(async () => {
  loadEnv();
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await closeDbPool();
});

describe('reconcileRealized for lifts', () => {
  it('ticks a logged lift, marks a missed one after tracking began, ignores physio and is idempotent', async () => {
    const done = await planned('done', '2031-06-03');
    const missed = await planned('missed', '2031-06-05');
    await query(
      `INSERT INTO public.lifting_sessions (date, session_type, source, started_at, duration_min, planned_session_id)
       VALUES ('2031-06-03', 'A', 'app', '2031-06-03T20:40:00Z', 68, $1),
              ('2031-06-05', 'physio', 'app', '2031-06-05T18:00:00Z', 20, NULL)`,
      [done],
    );

    const first = await reconcileRealized(window);
    expect(first.changes.map((c) => c.outcome.status).sort()).toEqual([
      'done',
      'not_done',
    ]);

    expect(await outcomeOf(done)).toMatchObject({
      status: 'completed',
      outcome: { status: 'done', actualDurationMin: 68, actualStart: '22:40' },
    });
    // The 05 physio session (not a lift) must not count: the 05 lift is a miss.
    expect((await outcomeOf(missed)).outcome).toMatchObject({
      status: 'not_done',
    });

    const second = await reconcileRealized(window);
    expect(second.changes).toEqual([]);
  });
});
