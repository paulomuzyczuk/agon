import {
  changedRows,
  discardRows,
  exerciseUpdateRow,
  finishRows,
  restRow,
  setRow,
  startRows,
} from '@/lib/lifting/liftRows';
import { SYNC_TABLES } from '@/lib/sync/schema';
import { startWorkout, workoutReducer } from '@/lib/lifting/workoutState';

const T0 = Date.parse('2031-01-14T20:00:00Z');
let n = 0;
const uuid = (k: number) =>
  `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`;
const SESSION = uuid(1);
const ROUTINE = uuid(2);
const RX = uuid(3);
const plan = {
  targetReps: 8,
  targetWeightKg: 60,
  hintWeightKg: 60,
  hintReps: 8,
};
const state0 = () =>
  startWorkout(
    SESSION,
    T0,
    [{ exercise: 'Press', routineExerciseId: RX, sets: [plan, plan] }],
    () => uuid(100 + ++n),
  );

describe('lift rows', () => {
  it('writes the session and every planned exercise at the start', () => {
    const rows = startRows(state0(), {
      date: '2031-01-14',
      routineId: ROUTINE,
      sessionType: 'A',
    });
    expect(rows[0]).toMatchObject({
      table: 'lifting_sessions',
      id: SESSION,
      values: {
        date: '2031-01-14',
        session_type: 'A',
        source: 'app',
        routine_id: ROUTINE,
        started_at: '2031-01-14T20:00:00.000Z',
      },
    });
    expect(rows[1]).toMatchObject({
      table: 'lifting_exercises',
      values: {
        session_id: SESSION,
        exercise: 'Press',
        exercise_order: 0,
        routine_exercise_id: RX,
        skipped: false,
      },
    });
  });

  it('writes a logged set with hint, targets and timing, then its measured rest', () => {
    let s = state0();
    s = workoutReducer(s, { type: 'startSet', exercise: 0, now: T0 + 1000 });
    s = workoutReducer(s, {
      type: 'logSet',
      exercise: 0,
      now: T0 + 41_000,
      reps: 8,
      weightKg: 62.5,
      rpe: 8,
    });
    const ex = s.exercises[0]!;
    const row = setRow(ex.id, ex.sets[0]!);
    expect(row.values).toMatchObject({
      exercise_id: ex.id,
      set_number: 1,
      reps: 8,
      weight_kg: 62.5,
      rpe: 8,
      rest_s: null,
      hint_weight_kg: 60,
      hint_reps: 8,
      target_reps: 8,
      completed_at: '2031-01-14T20:00:41.000Z',
      duration_s: null,
    });
    s = workoutReducer(s, {
      type: 'startSet',
      exercise: 0,
      now: T0 + 41_000 + 95_000,
    });
    expect(restRow(s.exercises[0]!.sets[0]!)).toEqual({
      table: 'lifting_sets',
      id: ex.sets[0]!.id,
      values: { rest_s: 95 },
    });
  });

  it('every field it writes is on the sync whitelist (a typo would be rejected by the server)', () => {
    let s = state0();
    s = workoutReducer(s, {
      type: 'logSet',
      exercise: 0,
      now: T0,
      reps: 1,
      weightKg: 1,
      rpe: null,
    });
    s = workoutReducer(s, { type: 'finish', now: T0 + 60_000 });
    const rows = [
      ...startRows(s, {
        date: '2031-01-14',
        routineId: ROUTINE,
        sessionType: 'A',
      }),
      setRow(s.exercises[0]!.id, s.exercises[0]!.sets[0]!),
      restRow(s.exercises[0]!.sets[0]!),
      exerciseUpdateRow(s.exercises[0]!),
      ...finishRows(s, { kneeCheck: 'sore', perceivedEffort: 7 }),
    ];
    for (const r of rows) {
      const spec = (
        SYNC_TABLES as Record<
          string,
          {
            fields: Record<
              string,
              { safeParse(v: unknown): { success: boolean } }
            >;
          }
        >
      )[r.table]!;
      for (const [field, value] of Object.entries(r.values)) {
        expect(`${r.table}.${field}:${field in spec.fields}`).toBe(
          `${r.table}.${field}:true`,
        );
        expect(
          `${r.table}.${field}:${spec.fields[field]!.safeParse(value).success}`,
        ).toBe(`${r.table}.${field}:true`);
      }
    }
  });

  it('closes the session with end time, duration and the knee check', () => {
    const s = workoutReducer(state0(), {
      type: 'finish',
      now: T0 + 65 * 60_000 + 20_000,
    });
    expect(
      finishRows(s, { kneeCheck: 'fine', perceivedEffort: 8 })[0]!.values,
    ).toEqual({
      ended_at: '2031-01-14T21:05:20.000Z',
      duration_min: 65,
      knee_check: 'fine',
      perceived_effort: 8,
      notes: null,
    });
  });
});

describe('changedRows', () => {
  const run = (...a: Parameters<typeof workoutReducer>[1][]) => {
    const start = state0();
    return { start, end: a.reduce(workoutReducer, start) };
  };

  it('queues the completed set, then only its rest when the next set starts', () => {
    const a = run(
      { type: 'startSet', exercise: 0, now: T0 },
      {
        type: 'logSet',
        exercise: 0,
        now: T0 + 30_000,
        reps: 8,
        weightKg: 60,
        rpe: 8,
      },
    );
    const rows = changedRows(state0(), a.end);
    expect(
      rows.map((r) => [r.table, Object.keys(r.values).includes('weight_kg')]),
    ).toEqual([['lifting_sets', true]]);

    const b = workoutReducer(a.end, {
      type: 'startSet',
      exercise: 0,
      now: T0 + 90_000,
    });
    expect(changedRows(a.end, b)).toEqual([restRow(b.exercises[0]!.sets[0]!)]);
  });

  it('queues nothing for a pure timer change and an exercise row for swap/skip', () => {
    const logged = run(
      { type: 'startSet', exercise: 0, now: T0 },
      {
        type: 'logSet',
        exercise: 0,
        now: T0 + 1000,
        reps: 8,
        weightKg: 60,
        rpe: null,
      },
    ).end;
    const resting = workoutReducer(logged, {
      type: 'startRest',
      now: T0 + 1000,
      durationS: 60,
    });
    expect(changedRows(logged, resting)).toEqual([]);
    const swapped = workoutReducer(logged, {
      type: 'swapExercise',
      exercise: 0,
      to: 'Push-ups',
    });
    expect(changedRows(logged, swapped).map((r) => r.table)).toEqual([
      'lifting_exercises',
    ]);
  });
});

describe('discardRows', () => {
  it('tombstones the session only', () => {
    expect(discardRows(state0(), T0)).toEqual([
      {
        table: 'lifting_sessions',
        id: SESSION,
        values: { deleted_at: '2031-01-14T20:00:00.000Z' },
      },
    ]);
  });

  it('writes both sides of a per-side hold (MZY-619)', () => {
    let s = state0();
    s = workoutReducer(s, { type: 'startSet', exercise: 0, now: T0 });
    s = workoutReducer(s, {
      type: 'finishSide',
      exercise: 0,
      now: T0 + 45_000,
      durationS: 40,
    });
    // nothing to queue until the set completes (the first side lives in the saved state)
    expect(changedRows(state0(), s)).toEqual([]);
    const done = workoutReducer(s, {
      type: 'logSet',
      exercise: 0,
      now: T0 + 95_000,
      reps: null,
      weightKg: null,
      rpe: null,
      durationS: 40,
      durationOtherSideS: 38,
    });
    expect(
      setRow(done.exercises[0]!.id, done.exercises[0]!.sets[0]!).values,
    ).toMatchObject({
      reps: null,
      duration_s: 40,
      duration_other_side_s: 38,
    });
  });
});
