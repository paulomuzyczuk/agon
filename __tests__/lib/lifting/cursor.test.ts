import { currentCursor, segments, setsRemaining } from '@/lib/lifting/cursor';
import {
  startWorkout,
  workoutReducer,
  type WorkoutAction,
} from '@/lib/lifting/workoutState';

const none = {
  targetReps: null,
  targetWeightKg: null,
  hintWeightKg: null,
  hintReps: null,
};
let n = 0;
const fresh = () =>
  startWorkout(
    's',
    1,
    [
      { exercise: 'A', routineExerciseId: null, sets: [none, none] },
      { exercise: 'B', routineExerciseId: null, sets: [none] },
    ],
    () => `i${++n}`,
  );
const log = (exercise: number): WorkoutAction => ({
  type: 'logSet',
  exercise,
  now: 5,
  reps: 1,
  weightKg: 1,
  rpe: null,
});
const run = (...a: WorkoutAction[]) => a.reduce(workoutReducer, fresh());

describe('workout cursor', () => {
  it('starts at the first set and moves through sets then exercises', () => {
    expect(currentCursor(fresh())).toEqual({ exercise: 0, set: 0 });
    expect(currentCursor(run(log(0)))).toEqual({ exercise: 0, set: 1 });
    expect(currentCursor(run(log(0), log(0)))).toEqual({ exercise: 1, set: 0 });
  });
  it('skips skipped exercises and ends with null', () => {
    expect(currentCursor(run({ type: 'skipExercise', exercise: 0 }))).toEqual({
      exercise: 1,
      set: 0,
    });
    expect(currentCursor(run(log(0), log(0), log(1)))).toBeNull();
  });
  it('an added set re-opens a finished exercise', () => {
    const s = run(log(0), log(0), log(1), {
      type: 'addSet',
      exercise: 1,
      id: 'x',
    });
    expect(currentCursor(s)).toEqual({ exercise: 1, set: 1 });
  });
  it('counts remaining sets and builds progress segments', () => {
    const s = run(log(0), log(0), { type: 'skipExercise', exercise: 1 });
    expect(setsRemaining(fresh())).toBe(3);
    expect(setsRemaining(s)).toBe(0);
    expect(segments(s)).toEqual(['done', 'skipped']);
    expect(segments(run(log(0)))).toEqual(['todo', 'todo']);
  });
});
