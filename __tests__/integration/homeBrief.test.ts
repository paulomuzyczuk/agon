import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { getHomeBrief } from '@/services/homeBrief';
import { GET as homeGet } from '@/app/api/home/route';
import { buildReminders } from '@/lib/homeBrief';

// Integration lane (agon_test). MZY-615: the home page's read side. Fictional
// fixtures: plan keys prefixed zz-home, dates in 2031.

const DAY = '2031-06-02';

const cleanupLift = async () => {
  await query(
    `DELETE FROM public.lifting_sessions WHERE notes LIKE 'zz-home%'`,
  ); // cascades
  await query(`DELETE FROM public.lift_routines WHERE code IN ('Z', 'ZP')`); // cascades
  await query(`DELETE FROM public.injuries WHERE description LIKE 'zz-home%'`);
};

const cleanup = async () => {
  await cleanupLift();
  await query(
    `DELETE FROM public.planned_sessions WHERE plan_key LIKE 'zz-home%'`,
  );
  await query(
    `DELETE FROM public.body_metrics WHERE external_id LIKE 'zz-home%'`,
  );
  await query(
    `DELETE FROM public.sleep_sessions WHERE external_id LIKE 'zz-home%'`,
  );
};

beforeAll(async () => {
  loadEnv();
  await cleanup();
  await query(
    `INSERT INTO public.planned_sessions (date, session_kind, description, target_session_type, status, plan_key, start_time, start_time_priority)
     VALUES ($1,'lift','Lift C — pull / posterior chain','gymC','synced','zz-home-1', NULL, NULL),
            ($1,'run','Easy run','easy','completed','zz-home-2','07:30','suggested'),
            ($1,'run','Skipped run','easy','skipped','zz-home-3', NULL, NULL)`,
    [DAY],
  );
  await query(
    `INSERT INTO public.body_metrics (date, weight_kg, source, external_id)
     VALUES ('2031-05-31', 80, 'manual', 'zz-home-w1')`,
  );
});
afterAll(async () => {
  await cleanup();
  await closeReadPool();
  await closeDbPool();
});

describe('getHomeBrief', () => {
  it("returns the day's plan in time order, without skipped sessions", async () => {
    const brief = await getHomeBrief(DAY);
    expect(brief.planned.map((p) => p.description)).toEqual([
      'Easy run',
      'Lift C — pull / posterior chain',
    ]);
    expect(brief.planned[0]).toMatchObject({
      kind: 'run',
      startTime: '07:30',
      status: 'completed',
    });
  });
  it('knows the last weight entry on or before the day, and a sleep gap', async () => {
    const brief = await getHomeBrief(DAY);
    expect(brief.lastWeightDate).toBe('2031-05-31');
    expect(brief.sleep).toBeNull(); // nothing is ingested for 2031
    expect(buildReminders(brief).map((r) => r.key)).toEqual(['sleep']);
  });
  it("sums last night's sleep when it arrived, and only counts the last two days", async () => {
    await query(
      `INSERT INTO public.sleep_sessions (date, source, log_id, minutes_asleep, external_id)
       VALUES ('2031-06-05','manual', 9100001, 400,'zz-home-s1'), ('2031-06-05','manual', 9100002, 30,'zz-home-s2'),
              ('2031-06-01','manual', 9100003, 450,'zz-home-s3')`,
    );
    expect((await getHomeBrief('2031-06-05')).sleep).toMatchObject({
      date: '2031-06-05',
      minutes: 430,
    });
    expect((await getHomeBrief('2031-06-06')).sleep).toMatchObject({
      date: '2031-06-05',
      minutes: 430,
    }); // yesterday still counts
    expect((await getHomeBrief('2031-06-07')).sleep).toBeNull(); // too old
  });
  it('a day with no weight in 7 days asks for it', async () => {
    const brief = await getHomeBrief('2031-06-20');
    expect(buildReminders(brief).map((r) => r.key)).toEqual([
      'sleep',
      'weight',
    ]);
  });
  it('a day with no plan at all returns an empty list', async () => {
    expect((await getHomeBrief('2031-07-15')).planned).toEqual([]);
  });
});

async function seedLift() {
  const r = await query<{ id: string }>(
    `INSERT INTO public.lift_routines (code, name, kind, weekdays) VALUES ('Z', 'zz-home', 'lift', '{1}') RETURNING id`,
  );
  await query(
    `INSERT INTO public.lift_routine_exercises (routine_id, position, exercise, sets, rep_min, rep_max, increment_kg)
     VALUES ($1, 1, 'Zz-home raise', 3, 8, 12, 1), ($1, 2, 'Zz-home plank', 2, NULL, NULL, NULL)`,
    [r.rows[0]!.id],
  );
  await query(
    `INSERT INTO public.lift_routines (code, name, kind, weekdays, ends_on)
     VALUES ('ZP', 'zz-home physio', 'physio', '{1,3,5}', '2031-12-31')`,
  );
  // An older session (ignored) and a newer one (the hint comes from it).
  for (const [date, reps, knee] of [
    ['2031-05-10', [8, 8, 8], 'pain'],
    ['2031-05-20', [12, 11, 10], 'fine'],
    ['2031-05-27', [12, 12, 12], 'fine'],
  ] as const) {
    const s = await query<{ id: string }>(
      `INSERT INTO public.lifting_sessions (date, session_type, source, notes, knee_check)
       VALUES ($1, 'Z', 'manual', 'zz-home', $2) RETURNING id`,
      [date, knee],
    );
    const e = await query<{ id: string }>(
      `INSERT INTO public.lifting_exercises (session_id, exercise, exercise_order) VALUES ($1, 'Zz-home raise', 0) RETURNING id`,
      [s.rows[0]!.id],
    );
    for (const [i, n] of reps.entries())
      await query(
        `INSERT INTO public.lifting_sets (exercise_id, set_number, reps, weight_kg, rpe) VALUES ($1, $2, $3, 8, 8)`,
        [e.rows[0]!.id, i + 1, n],
      );
  }
}

describe('home lift notes', () => {
  beforeAll(async () => {
    await query(
      `INSERT INTO public.planned_sessions (date, session_kind, description, target_session_type, status, plan_key)
       VALUES ('2031-06-03','lift','Lift Z — zz-home','gymZ','synced','zz-home-lift')`,
    );
    await seedLift();
  });
  it("gives the progress hint of tonight's lift from the last two sessions", async () => {
    const brief = await getHomeBrief('2031-06-03');
    expect(brief.hint).toEqual({
      routine: 'Z',
      title: 'Progress hint: zz-home raise 9 kg × 8',
      text: 'Last time 12, 12, 12 at 8 kg. Every set reached 12. Add weight and start the range again.',
    });
  });
  it('has no hint on a day without a planned lift, or once the lift is done', async () => {
    expect((await getHomeBrief('2031-06-04')).hint).toBeNull();
    await query(
      `UPDATE public.planned_sessions SET status = 'completed' WHERE plan_key = 'zz-home-lift'`,
    );
    expect((await getHomeBrief('2031-06-03')).hint).toBeNull();
    await query(
      `UPDATE public.planned_sessions SET status = 'synced' WHERE plan_key = 'zz-home-lift'`,
    );
  });
  it('ignores sessions that are deleted or on or after the day', async () => {
    await query(
      `UPDATE public.lifting_sessions SET deleted_at = now() WHERE date = '2031-05-27' AND notes = 'zz-home'`,
    );
    expect((await getHomeBrief('2031-06-03')).hint?.text).toMatch(
      /^Last time 12, 11, 10 at 8 kg\. Aim for 11/,
    );
    await query(
      `UPDATE public.lifting_sessions SET deleted_at = NULL WHERE notes = 'zz-home'`,
    );
    expect((await getHomeBrief('2031-05-27')).hint).toBeNull(); // no plan that day
  });
  it('reports the knee over the last lifts and the physio schedule', async () => {
    expect((await getHomeBrief('2031-06-01')).knee).toEqual({
      title: 'Knee: fine at the last lift, pain before',
      text: 'Home physio is on for Monday.',
      attention: false,
      physioChip: true,
    });
  });
  it('has no knee note without a recent check or an active injury, and shows one with an injury', async () => {
    expect((await getHomeBrief('2031-09-01')).knee).toBeNull(); // checks are over 30 days old
    await query(
      `INSERT INTO public.injuries (onset_date, body_part, description, status)
       VALUES ('2031-08-01', 'Left knee', 'zz-home', 'improving')`,
    );
    expect((await getHomeBrief('2031-09-01')).knee).toMatchObject({
      title: 'Knee: no check logged yet',
    });
    await query(
      `UPDATE public.injuries SET status = 'resolved' WHERE description = 'zz-home'`,
    );
    expect((await getHomeBrief('2031-09-01')).knee).toBeNull();
  });
  it('drops the physio chip once physio is logged that day', async () => {
    await query(
      `INSERT INTO public.lifting_sessions (date, session_type, source, notes)
       VALUES ('2031-06-02', 'physio', 'manual', 'zz-home')`,
    );
    expect((await getHomeBrief('2031-06-02')).knee).toMatchObject({
      text: 'Home physio done today.',
      physioChip: false,
    });
  });
});

describe('GET /api/home', () => {
  const get = (qs: string) =>
    homeGet(new Request(`http://localhost/api/home${qs}`));
  it('answers with the brief for a valid date', async () => {
    const res = await get(`?date=${DAY}`);
    expect(res.status).toBe(200);
    expect((await res.json()).planned).toHaveLength(2);
  });
  it('rejects a missing or malformed date with 400', async () => {
    expect((await get('')).status).toBe(400);
    expect((await get('?date=02-06-2031')).status).toBe(400);
    expect((await get("?date=2031-06-02';DROP TABLE x")).status).toBe(400);
  });
});
