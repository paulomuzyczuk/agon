import { planWorkout, routineExercises } from '@/lib/lifting/sessionSetup';
import { loggedSession, replicaWith } from './fixtures';

const rx = (
  id: string,
  position: number,
  over: Record<string, unknown> = {},
) => ({
  id,
  routine_id: 'r1',
  position,
  exercise: 'Press',
  mode: 'reps',
  sets: 3,
  rep_min: 8,
  rep_max: 10,
  seconds: null,
  rest_s: 90,
  per_side: false,
  superset_group: null,
  increment_kg: 2,
  optional: false,
  notes: null,
  deleted_at: null,
  ...over,
});

describe('planWorkout', () => {
  it('orders the routine, builds sets and attaches the hint from history', () => {
    const tables = replicaWith(
      [
        loggedSession('2031-01-07', 'Press', [
          [40, 10, 8],
          [40, 10, 8],
          [40, 10, 9],
        ]),
      ],
      {
        lift_routine_exercises: [
          rx('x2', 2, {
            exercise: 'Plank',
            mode: 'time',
            seconds: 40,
            rep_min: null,
            rep_max: null,
            sets: 2,
            increment_kg: null,
          }),
          rx('x1', 1),
          rx('gone', 3, { deleted_at: '2031-01-01T00:00:00Z' }),
          { ...rx('other', 1), routine_id: 'r2' },
        ],
      },
    );
    const exercises = routineExercises(tables, 'r1');
    expect(exercises.map((e) => e.id)).toEqual(['x1', 'x2']);

    const { planned, meta } = planWorkout(exercises, tables, '2031-01-14');
    expect(planned.map((p) => [p.exercise, p.sets.length])).toEqual([
      ['Press', 3],
      ['Plank', 2],
    ]);
    expect(meta[0]).toMatchObject({
      restS: 90,
      mode: 'reps',
      last: '40 kg · 10, 10, 10',
      hint: { weightKg: 42, reps: 8, reason: 'reached_top' },
    });
    // The hint is stored on every planned set so it can be saved with the set.
    expect(planned[0]!.sets[0]).toEqual({
      targetReps: 8,
      targetWeightKg: 42,
      hintWeightKg: 42,
      hintReps: 8,
    });
    // Timed exercises get no weight hint.
    expect(meta[1]).toMatchObject({
      mode: 'time',
      seconds: 40,
      hint: null,
      last: null,
    });
    expect(planned[1]!.sets[0]).toEqual({
      targetReps: null,
      targetWeightKg: null,
      hintWeightKg: null,
      hintReps: null,
    });
  });

  it('targets the top of the range with no history and stores no hint', () => {
    const tables = replicaWith([], { lift_routine_exercises: [rx('x1', 1)] });
    const { planned, meta } = planWorkout(
      routineExercises(tables, 'r1'),
      tables,
      '2031-01-14',
    );
    expect(meta[0]!.hint).toBeNull();
    expect(planned[0]!.sets[0]).toEqual({
      targetReps: 10,
      targetWeightKg: null,
      hintWeightKg: null,
      hintReps: null,
    });
  });
});
