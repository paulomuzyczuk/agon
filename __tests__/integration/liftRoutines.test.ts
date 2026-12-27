import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { loadExistingRoutines, upsertRoutine } from '@/services/liftRoutines';
import { RoutineSchema } from '@/lib/lifting/routineFile';
import { insertLiftingSession } from '@/services/lifting';

// MZY-523: re-seeding a routine updates the prescription, never creates
// duplicates and never touches logged data. Fictional routine.

const CODE = 'zz-seed-test';
const DATE = '2031-04-04';

const routine = (restS: number, extra: object[] = []) =>
  RoutineSchema.parse({
    code: CODE,
    name: 'Seed test',
    kind: 'lift',
    weekdays: [2],
    exercises: [
      {
        exercise: 'Press',
        sets: 3,
        repMin: 8,
        repMax: 10,
        restS,
        incrementKg: 2,
      },
      {
        exercise: 'Hold',
        mode: 'time',
        sets: 2,
        seconds: 30,
        restS: 45,
        perSide: true,
      },
      ...extra,
    ],
  });

async function cleanup() {
  await query('DELETE FROM public.lifting_sessions WHERE date = $1', [DATE]);
  await query('DELETE FROM public.lift_routines WHERE code = $1', [CODE]);
}
beforeAll(async () => {
  loadEnv();
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await closeDbPool();
});

describe('seeding routines', () => {
  it('is idempotent on (code, position), updates prescriptions, keeps active and logged rest', async () => {
    await upsertRoutine(routine(120));
    await upsertRoutine(routine(120));
    const count = async () =>
      (
        await query<{ n: string }>(
          `SELECT count(*) AS n FROM public.lift_routine_exercises e
           JOIN public.lift_routines r ON r.id = e.routine_id WHERE r.code = $1`,
          [CODE],
        )
      ).rows[0]!.n;
    expect(await count()).toBe('2');

    // The athlete deactivates the routine and logs a set with a measured rest.
    await query(
      `UPDATE public.lift_routines SET active = FALSE WHERE code = $1`,
      [CODE],
    );
    const { sessionId } = await insertLiftingSession({
      date: DATE,
      sessionType: 'A',
      durationMin: 50,
      perceivedEffort: 7,
      notes: null,
      exercises: [
        {
          exercise: 'Press',
          notes: null,
          sets: [
            {
              reps: 8,
              weightKg: 60,
              rpe: 8,
              restS: 94,
              isWarmup: false,
              isFailure: false,
              notes: null,
            },
          ],
        },
      ],
    });

    await upsertRoutine(
      routine(150, [
        { exercise: 'Third', sets: 1, repMin: 5, repMax: 5, restS: 30 },
      ]),
    );
    const ex = await query<{
      position: number;
      rest_s: number;
      seconds: number | null;
    }>(
      `SELECT e.position, e.rest_s, e.seconds FROM public.lift_routine_exercises e
         JOIN public.lift_routines r ON r.id = e.routine_id WHERE r.code = $1 ORDER BY e.position`,
      [CODE],
    );
    expect(ex.rows).toEqual([
      { position: 1, rest_s: 150, seconds: null },
      { position: 2, rest_s: 45, seconds: 30 },
      { position: 3, rest_s: 30, seconds: null },
    ]);
    const r = await query<{ active: boolean }>(
      `SELECT active FROM public.lift_routines WHERE code = $1`,
      [CODE],
    );
    expect(r.rows[0]!.active).toBe(false); // re-seed leaves `active` alone
    const set = await query<{ rest_s: number }>(
      `SELECT s.rest_s FROM public.lifting_sets s JOIN public.lifting_exercises e ON e.id = s.exercise_id
        WHERE e.session_id = $1`,
      [sessionId],
    );
    expect(set.rows[0]!.rest_s).toBe(94); // measured rest never overwritten by a prescription
  });

  it('keeps positions the file dropped and reports them', async () => {
    await upsertRoutine(routine(120)); // two exercises; position 3 exists from the previous test
    const existing = await loadExistingRoutines();
    expect(existing.get(CODE)!.positions).toEqual([1, 2, 3]);
  });
});
