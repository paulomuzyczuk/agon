import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { getHomeBrief } from '@/services/homeBrief';
import { getReadiness } from '@/services/homeReadiness';
import { getLastActivity, getWeekDistance } from '@/services/homeWeek';

// Integration lane (agon_test). MZY-615: the readiness v0 inputs, this week's
// distance and the last activity from real tables. Fictional data in June 2031
// (rows tagged zz-readiness through external_id / plan_key / notes).

const TODAY = '2031-06-04'; // a Wednesday; its week is 2031-06-02 to 2031-06-08
const day = (n: number) =>
  new Date(Date.UTC(2031, 5, 4 - n)).toISOString().slice(0, 10);

const cleanup = async () => {
  await query(
    `DELETE FROM public.hrv_daily WHERE date BETWEEN '2031-05-01' AND '2031-06-30'`,
  );
  await query(
    `DELETE FROM public.daily_activity WHERE date BETWEEN '2031-05-01' AND '2031-06-30'`,
  );
  await query(
    `DELETE FROM public.sleep_sessions WHERE external_id LIKE 'zz-readiness%'`,
  );
  await query(
    `DELETE FROM public.training_load_daily WHERE date BETWEEN '2031-05-01' AND '2031-06-30'`,
  );
  await query(
    `DELETE FROM public.planned_sessions WHERE plan_key LIKE 'zz-readiness%'`,
  );
  await query(
    `DELETE FROM public.runs WHERE date BETWEEN '2031-05-01' AND '2031-06-30'`,
  );
  await query(
    `DELETE FROM public.rides WHERE date BETWEEN '2031-05-01' AND '2031-06-30'`,
  );
  await query(
    `DELETE FROM public.lifting_sessions WHERE notes = 'zz-readiness'`,
  );
};

beforeAll(async () => {
  loadEnv();
  await cleanup();
  // 28 prior days of an even routine, then today's reading.
  for (let i = 1; i <= 28; i++) {
    const wobble = i % 2 ? 1 : -1;
    await query(
      `INSERT INTO public.hrv_daily (date, source, daily_rmssd) VALUES ($1,'manual',$2)`,
      [day(i), 60 + 5 * wobble],
    );
    await query(
      `INSERT INTO public.daily_activity (date, source, resting_hr) VALUES ($1,'manual',$2)`,
      [day(i), 52 + 2 * wobble],
    );
    await query(
      `INSERT INTO public.sleep_sessions (date, source, external_id, is_main_sleep, minutes_asleep) VALUES ($1,'manual',$2,true,$3)`,
      [day(i), `zz-readiness-${i}`, 450 + 30 * wobble],
    );
  }
  await query(
    `INSERT INTO public.hrv_daily (date, source, daily_rmssd) VALUES ($1,'manual',60)`,
    [TODAY],
  );
  await query(
    `INSERT INTO public.daily_activity (date, source, resting_hr) VALUES ($1,'manual',52)`,
    [TODAY],
  );
  await query(
    `INSERT INTO public.sleep_sessions (date, source, external_id, is_main_sleep, minutes_asleep) VALUES ($1,'manual','zz-readiness-0',true,450)`,
    [TODAY],
  );
  await query(
    `INSERT INTO public.training_load_daily (date, daily_load, ctl, atl, tsb, ctl_days, atl_days, tsb_mode) VALUES ($1, 40, 50, 50, 0, 42, 7, 'prev-day')`,
    [TODAY],
  );
  await query(
    `INSERT INTO public.planned_sessions (date, session_kind, description, target_distance_km, status, plan_key) VALUES
       ('2031-06-03','run','Easy run',10,'completed','zz-readiness-1'),
       ('2031-06-05','run','Easy run',12,'synced','zz-readiness-2'),
       ('2031-06-07','run','Long run — hills',25,'synced','zz-readiness-3'),
       ('2031-06-06','run','Skipped run',9,'skipped','zz-readiness-4'),
       ('2031-06-09','run','Next week',15,'synced','zz-readiness-5')`,
  );
  await query(
    `INSERT INTO public.runs (date, distance_km, duration_s, source) VALUES ('2031-06-03', 10.4, 3000, 'manual'), ('2031-05-30', 5, 1500, 'manual')`,
  );
  await query(
    `INSERT INTO public.rides (date, distance_km, duration_s, source) VALUES ('2031-06-04', 30, 4000, 'manual')`,
  );
  await query(
    `INSERT INTO public.lifting_sessions (date, session_type, notes) VALUES ('2031-06-02', 'gymA', 'zz-readiness')`,
  );
});
afterAll(async () => {
  await cleanup();
  await closeReadPool();
  await closeDbPool();
});

describe('readiness v0 from the database', () => {
  it('an ordinary day is 50 from all four inputs', async () => {
    const r = await getReadiness(TODAY);
    expect(r.score).toBe(50);
    expect(r.components.map((c) => c.key).sort()).toEqual([
      'form',
      'hrv',
      'rhr',
      'sleep',
    ]);
  });
  it('a nap does not count as the night, and a manual night is used as sleep', async () => {
    await query(
      `INSERT INTO public.sleep_sessions (date, source, external_id, is_main_sleep, minutes_asleep) VALUES ($1,'manual','zz-readiness-nap',false,120)`,
      [TODAY],
    );
    const sleep = (await getReadiness(TODAY)).components.find(
      (c) => c.key === 'sleep',
    )!;
    expect(sleep.value).toBe(450);
  });
  it('no data at all gives no score and says what is missing', async () => {
    const r = await getReadiness('2031-06-20');
    expect(r.score).toBeNull();
    expect(r.missing.length).toBeGreaterThanOrEqual(3);
  });
});

describe('this week and the last activity', () => {
  it('sums planned km (skipped and next week left out) against done km this week only', async () => {
    const w = await getWeekDistance(TODAY);
    expect(w).toEqual({
      plannedKm: 47,
      doneKm: 10.4,
      next: { date: '2031-06-05', title: 'Easy run', km: 12 },
    });
  });
  it('a week with nothing planned or run has no note', async () => {
    expect(await getWeekDistance('2031-06-18')).toBeNull();
  });
  it('the last activity is the newest of run, ride and lift', async () => {
    expect(await getLastActivity(TODAY)).toMatchObject({
      kind: 'ride',
      date: '2031-06-04',
      distanceKm: 30,
      durationMin: 67,
    });
    expect(await getLastActivity('2031-06-03')).toMatchObject({
      kind: 'run',
      date: '2031-06-03',
      distanceKm: 10.4,
    });
    expect(await getLastActivity('2031-06-02')).toMatchObject({
      kind: 'lift',
      title: 'gymA',
    });
    expect(await getLastActivity('2031-04-01')).toBeNull();
  });
  it('the home brief carries all three', async () => {
    const b = await getHomeBrief(TODAY);
    expect(b.readiness.score).toBe(50);
    expect(b.week?.plannedKm).toBe(47);
    expect(b.lastActivity?.kind).toBe('ride');
  });
});
