import {
  timedLog,
  restSeconds,
  startWorkout,
  workoutReducer,
  type WorkoutAction,
  type WorkoutState,
} from '@/lib/lifting/workoutState';
import { remainingMs } from '@/lib/lifting/restTimer';

const T0 = 1_800_000_000_000;
const plan = {
  targetReps: 8,
  targetWeightKg: 60,
  hintWeightKg: 60,
  hintReps: 8,
};

let n = 0;
const newId = () => `id-${++n}`;

function fresh(): WorkoutState {
  return startWorkout(
    's1',
    T0,
    [
      { exercise: 'Bench', routineExerciseId: 're1', sets: [plan, plan, plan] },
      { exercise: 'Row', routineExerciseId: 're2', sets: [plan, plan] },
    ],
    newId,
  );
}
const run = (s: WorkoutState, ...a: WorkoutAction[]) =>
  a.reduce(workoutReducer, s);
const log = (exercise: number, now: number): WorkoutAction => ({
  type: 'logSet',
  exercise,
  now,
  reps: 8,
  weightKg: 60,
  rpe: 8,
});

describe('restSeconds', () => {
  it('rounds the gap between completion and the next start', () => {
    expect(restSeconds(T0, T0 + 94_400)).toBe(94);
    expect(restSeconds(T0, T0 + 94_600)).toBe(95);
  });
  it('is null when either end is unknown and never negative', () => {
    expect(restSeconds(null, T0)).toBeNull();
    expect(restSeconds(T0, null)).toBeNull();
    expect(restSeconds(T0 + 5_000, T0)).toBe(0);
  });
});

describe('workout reducer', () => {
  it('starts and completes a set with weight, reps, RPE and the stored hint', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 + 1_000 },
      log(0, T0 + 40_000),
    );
    expect(s.exercises[0]!.sets[0]).toMatchObject({
      startedAt: T0 + 1_000,
      completedAt: T0 + 40_000,
      reps: 8,
      weightKg: 60,
      rpe: 8,
      hintWeightKg: 60,
      hintReps: 8,
      restS: null,
    });
  });

  it('stores the measured rest on the previous set when the next one starts', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      log(0, T0 + 40_000),
      { type: 'startRest', now: T0 + 40_000, durationS: 120 },
      { type: 'startSet', exercise: 0, now: T0 + 40_000 + 118_400 },
    );
    expect(s.exercises[0]!.sets[0]!.restS).toBe(118);
    expect(s.rest).toBeNull(); // starting the set ends the rest
  });

  it('measures the real rest when the timer was skipped', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      log(0, T0 + 30_000),
      { type: 'startRest', now: T0 + 30_000, durationS: 120 },
      { type: 'skipRest' },
      { type: 'startSet', exercise: 0, now: T0 + 50_000 },
    );
    expect(s.exercises[0]!.sets[0]!.restS).toBe(20);
  });

  it('is not changed by adjusting the timer: restS is the actual rest', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      log(0, T0 + 30_000),
      { type: 'startRest', now: T0 + 30_000, durationS: 60 },
      { type: 'adjustRest', deltaMs: 15_000 },
      { type: 'adjustRest', deltaMs: 15_000 },
      { type: 'startSet', exercise: 0, now: T0 + 30_000 + 75_000 },
    );
    expect(s.exercises[0]!.sets[0]!.restS).toBe(75);
  });

  it('stays correct when the app was backgrounded for minutes', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      log(0, T0 + 30_000),
      { type: 'startRest', now: T0 + 30_000, durationS: 90 },
    );
    const wake = T0 + 30_000 + 5 * 60_000 + 7_000; // asleep 5 min, no ticks
    expect(remainingMs(s.rest!, wake)).toBe(0);
    const after = workoutReducer(s, {
      type: 'startSet',
      exercise: 0,
      now: wake,
    });
    expect(after.exercises[0]!.sets[0]!.restS).toBe(307);
  });

  it('gives the last set of an exercise no rest, even when the next exercise starts', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 1, now: T0 },
      log(1, T0 + 20_000),
      { type: 'startSet', exercise: 1, now: T0 + 80_000 },
      log(1, T0 + 100_000),
      { type: 'startSet', exercise: 0, now: T0 + 160_000 },
    );
    const row = s.exercises[1]!.sets;
    expect(row[0]!.restS).toBe(60);
    expect(row[1]!.restS).toBeNull();
  });

  it('a repeated start tap does not stretch the previous rest', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      log(0, T0 + 30_000),
      { type: 'startSet', exercise: 0, now: T0 + 90_000 },
      { type: 'startSet', exercise: 0, now: T0 + 200_000 },
    );
    expect(s.exercises[0]!.sets[0]!.restS).toBe(60);
    expect(s.exercises[0]!.sets[1]!.startedAt).toBe(T0 + 90_000);
  });

  it('logging a timed set keeps duration and no reps', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      {
        type: 'logSet',
        exercise: 0,
        now: T0 + 40_000,
        reps: null,
        weightKg: null,
        rpe: null,
        durationS: 40,
      },
    );
    expect(s.exercises[0]!.sets[0]).toMatchObject({
      reps: null,
      durationS: 40,
    });
  });

  it('starts the rest on the exercise of the last completed set, and moves it on adjust', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 1, now: T0 },
      log(1, T0 + 10_000),
      { type: 'startRest', now: T0 + 10_000, durationS: 60 },
      { type: 'adjustRest', deltaMs: -15_000 },
    );
    expect(s.rest).toMatchObject({ exercise: 1, endsAt: T0 + 10_000 + 45_000 });
  });

  it('ignores a rest before any set was completed', () => {
    expect(
      workoutReducer(fresh(), { type: 'startRest', now: T0, durationS: 60 })
        .rest,
    ).toBeNull();
  });

  it('swaps (remembering the original), skips, adds a set and finishes', () => {
    const s = run(
      fresh(),
      { type: 'swapExercise', exercise: 0, to: 'Dumbbell press' },
      { type: 'swapExercise', exercise: 0, to: 'Push-ups' },
      { type: 'skipExercise', exercise: 1 },
      { type: 'addSet', exercise: 0, id: 'extra' },
      { type: 'finish', now: T0 + 3_600_000 },
    );
    expect(s.exercises[0]).toMatchObject({
      exercise: 'Push-ups',
      swappedFrom: 'Bench',
    });
    expect(s.exercises[0]!.sets).toHaveLength(4);
    expect(s.exercises[0]!.sets[3]).toMatchObject({
      setNumber: 4,
      id: 'extra',
    });
    expect(s.exercises[1]!.skipped).toBe(true);
    expect(s.endedAt).toBe(T0 + 3_600_000);
  });

  it('names the index when an exercise does not exist', () => {
    expect(() =>
      workoutReducer(fresh(), { type: 'skipExercise', exercise: 5 }),
    ).toThrow('no exercise at index 5 (have 2)');
  });

  it('is a pure JSON state: round-trips through persistence unchanged', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      log(0, T0 + 1_000),
    );
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('runs a per-side timed set: first side kept, second side logged with it (MZY-619)', () => {
    let s = run(fresh(), { type: 'startSet', exercise: 0, now: T0 });
    s = workoutReducer(s, {
      type: 'finishSide',
      exercise: 0,
      now: T0 + 45_000,
      durationS: 40,
    });
    expect(s.exercises[0]!.sets[0]).toMatchObject({
      durationS: 40,
      sideOneDoneAt: T0 + 45_000,
      completedAt: null,
    });
    // a repeated tap on "Done · switch side" must not overwrite the first hold
    const again = workoutReducer(s, {
      type: 'finishSide',
      exercise: 0,
      now: T0 + 50_000,
      durationS: 12,
    });
    expect(again).toEqual(s);
    s = workoutReducer(
      s,
      timedLog(0, T0 + 90_000, { durationS: 40, durationOtherSideS: 38 }),
    );
    expect(s.exercises[0]!.sets[0]).toMatchObject({
      reps: null,
      weightKg: null,
      durationS: 40,
      durationOtherSideS: 38,
      completedAt: T0 + 90_000,
    });
  });

  it('a set that is not per-side keeps a single hold and no second side', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      timedLog(0, T0 + 42_000, { durationS: 37, durationOtherSideS: null }),
    );
    expect(s.exercises[0]!.sets[0]).toMatchObject({
      durationS: 37,
      durationOtherSideS: null,
      sideOneDoneAt: null,
    });
  });

  it('survives persistence mid-set (state is plain JSON)', () => {
    const s = run(
      fresh(),
      { type: 'startSet', exercise: 0, now: T0 },
      { type: 'finishSide', exercise: 0, now: T0 + 45_000, durationS: 40 },
    );
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
