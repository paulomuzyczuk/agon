import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { listGoalRaces, nextGoalRace, upsertGoalRace, type GoalRaceSpec } from '@/services/goalRaces';
import { getSessionsToSync, setSessionStartTime, upsertPlannedSession } from '@/services/plannedSessions';
import { upsertAdjustment } from '@/services/sessionAdjustments';
import { mapSessionToEvent } from '@/services/googleCalendar/eventMap';

// Integration lane (agon_test). MZY-670: a goal race is its planned session's date
// and start time plus a venue time zone. Fictional races (slugs zz-), year 2031.

const DATE = '2031-05-04';
const spec: GoalRaceSpec = {
  slug: 'zz-night-ultra',
  name: 'Fictional Night Ultra',
  kind: 'ultra',
  priority: 'A',
  location: 'Nowhere',
  timeZone: 'America/Maceio',
  distanceKm: 70,
  goalTimeS: 39600,
  sessionDate: DATE,
  startTime: '23:30',
};

const cleanup = async () => {
  await query(`DELETE FROM public.goal_races WHERE slug LIKE 'zz-%'`);
  await query(
    `DELETE FROM public.session_adjustments WHERE planned_session_id IN
       (SELECT id FROM public.planned_sessions WHERE plan_key LIKE '2031-05-%')`,
  );
  await query(`DELETE FROM public.planned_sessions WHERE plan_key LIKE '2031-05-%'`);
};

async function seedSession(date = DATE): Promise<void> {
  await upsertPlannedSession({
    dateISO: date,
    block: 1,
    week: 1,
    sessionKind: 'run',
    description: 'Race: fictional night ultra',
    targetDistanceKm: 70,
    targetHrCap: null,
    targetSessionType: 'race',
    planKey: `${date}:run`,
  });
}

beforeAll(loadEnv);
beforeEach(async () => {
  await cleanup();
  await seedSession();
});
afterAll(async () => {
  await cleanup();
  await closeReadPool();
  await closeDbPool();
});

describe('creating a race', () => {
  it('links the planned session, pins its start time and keeps one date', async () => {
    const race = await upsertGoalRace(spec);
    const { rows } = await query<{ id: string; start_time: string; reason: string; date: string }>(
      `SELECT id, to_char(start_time,'HH24:MI') AS start_time, start_time_reason AS reason,
              to_char(date,'YYYY-MM-DD') AS date
         FROM public.planned_sessions WHERE plan_key = $1`,
      [`${DATE}:run`],
    );
    expect(race.plannedSessionId).toBe(rows[0]?.id);
    expect(rows[0]).toMatchObject({ start_time: '23:30', date: DATE });
    expect(race.date).toBe(DATE);
    expect(race.startTime).toBe('23:30');
    expect(race.startInstant).toBe('2031-05-05T02:30:00.000Z');
    // The race table has no date column to disagree with the session.
    const cols = await query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'goal_races'`,
    );
    expect(cols.rows.map((c) => c.column_name)).not.toEqual(expect.arrayContaining(['date']));
  });

  it('is idempotent on slug and never reopens a finished race', async () => {
    await upsertGoalRace(spec);
    await query(`UPDATE public.goal_races SET status = 'done' WHERE slug = $1`, [spec.slug]);
    await upsertGoalRace({ ...spec, goalTimeS: 36000 });
    const races = (await listGoalRaces()).filter((r) => r.slug === spec.slug);
    expect(races).toHaveLength(1);
    expect(races[0]).toMatchObject({ status: 'done', goalTimeS: 36000 });
  });

  it('names where it failed: no session, bad zone, bad time', async () => {
    await expect(upsertGoalRace({ ...spec, sessionDate: '2031-05-20' })).rejects.toThrow(/2031-05-20:run.*seed the plan/);
    await expect(upsertGoalRace({ ...spec, timeZone: 'Mars/Olympus' })).rejects.toThrow(/Mars\/Olympus/);
    await expect(upsertGoalRace({ ...spec, startTime: '25:00' })).rejects.toThrow();
  });
});

describe('the session is the one source of the date and time', () => {
  it('follows a date move through an adjustment', async () => {
    const race = await upsertGoalRace(spec);
    await upsertAdjustment(race.plannedSessionId, { date: '2031-05-11' }, 'manual');
    const moved = (await listGoalRaces()).find((r) => r.slug === spec.slug);
    expect(moved).toMatchObject({ date: '2031-05-11', startTime: '23:30', startInstant: '2031-05-12T02:30:00.000Z' });
  });

  it('follows a start time change', async () => {
    const race = await upsertGoalRace(spec);
    await setSessionStartTime(race.plannedSessionId, '22:00', 'moved by the organiser');
    const changed = (await listGoalRaces()).find((r) => r.slug === spec.slug);
    expect(changed).toMatchObject({ startTime: '22:00', startInstant: '2031-05-05T01:00:00.000Z' });
  });
});

describe('the calendar sync gets the race zone', () => {
  it('maps the race session into its own zone, ending after midnight', async () => {
    await upsertGoalRace(spec);
    const row = (await getSessionsToSync('2031-05-01')).find((s) => s.date === DATE);
    expect(row?.timeZone).toBe('America/Maceio');
    const event = mapSessionToEvent(row as NonNullable<typeof row>, { timeZone: 'Europe/Berlin' });
    expect(event.start).toEqual({ dateTime: `${DATE}T23:30:00`, timeZone: 'America/Maceio' });
    expect(event.end.dateTime.startsWith('2031-05-05T')).toBe(true);
    expect(event.end.timeZone).toBe('America/Maceio');
  });

  it('leaves an ordinary session in the sync zone', async () => {
    await seedSession('2031-05-06');
    const row = (await getSessionsToSync('2031-05-01')).find((s) => s.date === '2031-05-06');
    expect(row?.timeZone).toBeNull();
    expect(mapSessionToEvent(row as NonNullable<typeof row>, { timeZone: 'Europe/Berlin' }).start.timeZone).toBe('Europe/Berlin');
  });
});

describe('nextGoalRace', () => {
  it('returns the next upcoming race of the asked priority, and skips finished ones', async () => {
    await seedSession('2031-05-18');
    await upsertGoalRace(spec);
    await upsertGoalRace({ ...spec, slug: 'zz-b-race', priority: 'B', sessionDate: '2031-05-18', timeZone: 'Europe/Madrid', startTime: '09:00' });
    expect((await nextGoalRace('2031-05-01', ['A']))?.slug).toBe(spec.slug);
    expect((await nextGoalRace('2031-05-01'))?.slug).toBe(spec.slug);
    expect((await nextGoalRace('2031-05-05', ['A']))).toBeNull();
    expect((await nextGoalRace('2031-05-05'))?.slug).toBe('zz-b-race');
    await query(`UPDATE public.goal_races SET status = 'dns' WHERE slug = 'zz-b-race'`);
    expect(await nextGoalRace('2031-05-05')).toBeNull();
  });
});
