import { summarizeWorkout } from '@/lib/lifting/summary';
import {
  startWorkout,
  workoutReducer,
  type WorkoutAction,
} from '@/lib/lifting/workoutState';

const T0 = 1_900_000_000_000;
let n = 0;
const plan = {
  targetReps: 8,
  targetWeightKg: 60,
  hintWeightKg: 60,
  hintReps: 8,
};
const none = {
  targetReps: null,
  targetWeightKg: null,
  hintWeightKg: null,
  hintReps: null,
};

function workout() {
  const acts: WorkoutAction[] = [
    { type: 'startSet', exercise: 0, now: T0 },
    {
      type: 'logSet',
      exercise: 0,
      now: T0 + 30_000,
      reps: 8,
      weightKg: 60,
      rpe: 8,
    }, // followed
    { type: 'startSet', exercise: 0, now: T0 + 30_000 + 100_000 }, // rest 100
    {
      type: 'logSet',
      exercise: 0,
      now: T0 + 160_000,
      reps: 6,
      weightKg: 57.5,
      rpe: 9,
    }, // lower
    { type: 'startSet', exercise: 1, now: T0 + 160_000 + 50_000 },
    {
      type: 'logSet',
      exercise: 1,
      now: T0 + 250_000,
      reps: null,
      weightKg: null,
      rpe: null,
      durationS: 40,
    },
    { type: 'finish', now: T0 + 30 * 60_000 },
  ];
  return acts.reduce(
    workoutReducer,
    startWorkout(
      's',
      T0,
      [
        { exercise: 'Press', routineExerciseId: 'a', sets: [plan, plan] },
        { exercise: 'Plank', routineExerciseId: 'b', sets: [none] },
      ],
      () => `i${++n}`,
    ),
  );
}

describe('workout summary', () => {
  const s = summarizeWorkout(workout(), [120, 45], {
    Press: 60 * (1 + 8 / 30) * 0.9,
  });

  it('totals duration, sets and volume (timed sets add none)', () => {
    expect(s.durationMin).toBe(30);
    expect(s.setsLogged).toBe(3);
    expect(s.volumeKg).toBe(60 * 8 + 57.5 * 6);
  });
  it('averages RPE over logged sets and compares measured to prescribed rest', () => {
    expect(s.avgRpe).toBe(8.5);
    expect(s.avgRestS).toBe(100); // only set 1 of Press has a measured rest (the last set of each exercise has none)
    expect(s.prescribedRestS).toBe(120);
  });
  it('counts hints followed over hints shown', () => {
    expect([s.hintsFollowed, s.hintsShown]).toEqual([1, 2]);
  });
  it('lists exercises with a new best e1RM, never on a first-ever log', () => {
    expect(s.newBests).toEqual(['Press']);
    expect(summarizeWorkout(workout(), [120, 45], {}).newBests).toEqual([]);
  });
});
