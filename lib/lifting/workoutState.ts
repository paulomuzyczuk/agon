import { type Rest, adjust, startRest } from './restTimer';

// Reducer for one live workout (MZY-523). Every transition takes the time as a
// parameter (no clock inside), so it is deterministic and unit-tested, and the
// whole state is plain JSON that lib/lifting/activeSession.ts persists before
// each await. Pure.
//
// rest_s of a set (decision 2) = seconds between that set's completion and the
// START of the next set of the same exercise. It is measured, not prescribed:
// skipping or adjusting the rest timer, or the app sleeping, never changes it.
// The last set of an exercise has no rest (null).

export interface SetState {
  /** Row id in lifting_sets (client-generated so the set can sync offline). */
  id: string;
  setNumber: number;
  startedAt: number | null;
  completedAt: number | null;
  reps: number | null;
  weightKg: number | null;
  rpe: number | null;
  /** Timed sets: seconds actually held/jumped (reps stays null). */
  durationS: number | null;
  /** Per-side timed sets: when the first side's hold ended (the second side's get-ready starts here). */
  sideOneDoneAt: number | null;
  /** Per-side timed sets: seconds held on the second side (durationS is the first). */
  durationOtherSideS: number | null;
  restS: number | null;
  targetReps: number | null;
  targetWeightKg: number | null;
  hintWeightKg: number | null;
  hintReps: number | null;
}

export interface ExerciseState {
  /** Row id in lifting_exercises. */
  id: string;
  exercise: string;
  /** Prescription row this came from; null for an added ad-hoc exercise. */
  routineExerciseId: string | null;
  skipped: boolean;
  swappedFrom: string | null;
  sets: SetState[];
}

export interface WorkoutState {
  sessionId: string;
  startedAt: number;
  endedAt: number | null;
  exercises: ExerciseState[];
  /** The rest in progress and the exercise it belongs to; null when none. */
  rest: (Rest & { exercise: number }) | null;
}

export interface SetPlan {
  targetReps: number | null;
  targetWeightKg: number | null;
  hintWeightKg: number | null;
  hintReps: number | null;
}

export type WorkoutAction =
  | { type: 'startSet'; exercise: number; now: number }
  | {
      type: 'logSet';
      exercise: number;
      now: number;
      reps: number | null;
      weightKg: number | null;
      rpe: number | null;
      durationS?: number | null;
      durationOtherSideS?: number | null;
    }
  | { type: 'finishSide'; exercise: number; now: number; durationS: number }
  | { type: 'startRest'; now: number; durationS: number }
  | { type: 'skipRest' }
  | { type: 'adjustRest'; deltaMs: number }
  | { type: 'swapExercise'; exercise: number; to: string }
  | { type: 'skipExercise'; exercise: number }
  | { type: 'addSet'; exercise: number; id: string; plan?: SetPlan }
  | { type: 'finish'; now: number };

const NO_PLAN: SetPlan = {
  targetReps: null,
  targetWeightKg: null,
  hintWeightKg: null,
  hintReps: null,
};

export function newSet(
  id: string,
  setNumber: number,
  plan: SetPlan = NO_PLAN,
): SetState {
  return {
    id,
    setNumber,
    startedAt: null,
    completedAt: null,
    reps: null,
    weightKg: null,
    rpe: null,
    durationS: null,
    sideOneDoneAt: null,
    durationOtherSideS: null,
    restS: null,
    ...plan,
  };
}

export interface PlannedExercise {
  exercise: string;
  routineExerciseId: string | null;
  sets: SetPlan[];
}

export function startWorkout(
  sessionId: string,
  now: number,
  planned: PlannedExercise[],
  newId: () => string,
): WorkoutState {
  return {
    sessionId,
    startedAt: now,
    endedAt: null,
    exercises: planned.map((p) => ({
      id: newId(),
      exercise: p.exercise,
      routineExerciseId: p.routineExerciseId,
      skipped: false,
      swappedFrom: null,
      sets: p.sets.map((plan, i) => newSet(newId(), i + 1, plan)),
    })),
    rest: null,
  };
}

/** Whole seconds rested between a completion and the next start; null if either is unknown. */
export function restSeconds(
  completedAt: number | null,
  nextStartedAt: number | null,
): number | null {
  if (completedAt == null || nextStartedAt == null) return null;
  return Math.max(0, Math.round((nextStartedAt - completedAt) / 1000));
}

function mapExercise(
  s: WorkoutState,
  idx: number,
  fn: (e: ExerciseState) => ExerciseState,
): WorkoutState {
  const target = s.exercises[idx];
  if (!target)
    throw new Error(
      `workoutState: no exercise at index ${idx} (have ${s.exercises.length})`,
    );
  return {
    ...s,
    exercises: s.exercises.map((e, i) => (i === idx ? fn(e) : e)),
  };
}

/** The set being worked on: started, not completed; else the first untouched one. */
function activeIndex(e: ExerciseState): number {
  const running = e.sets.findIndex(
    (x) => x.startedAt != null && x.completedAt == null,
  );
  return running >= 0
    ? running
    : e.sets.findIndex((x) => x.startedAt == null && x.completedAt == null);
}

function startSet(
  s: WorkoutState,
  exercise: number,
  now: number,
): WorkoutState {
  const next = mapExercise(s, exercise, (e) => {
    const i = activeIndex(e);
    // Nothing left to start, or the set is already running: keep its start
    // (a repeated tap must not stretch the previous set's measured rest).
    if (i < 0 || e.sets[i]!.startedAt != null) return e;
    const sets = e.sets.map((x, j) => {
      if (j === i) return { ...x, startedAt: now };
      // The previous completed set learns its rest now that the next one began.
      if (j === i - 1 && x.completedAt != null)
        return { ...x, restS: restSeconds(x.completedAt, now) };
      return x;
    });
    return { ...e, sets };
  });
  return { ...next, rest: null }; // starting the next set ends the rest
}

function logSet(
  s: WorkoutState,
  a: Extract<WorkoutAction, { type: 'logSet' }>,
): WorkoutState {
  return mapExercise(s, a.exercise, (e) => {
    const i = activeIndex(e);
    if (i < 0) return e;
    const sets = e.sets.map((x, j) =>
      j === i
        ? {
            ...x,
            startedAt: x.startedAt ?? a.now,
            completedAt: a.now,
            reps: a.reps,
            weightKg: a.weightKg,
            rpe: a.rpe,
            durationS: a.durationS ?? null,
            durationOtherSideS: a.durationOtherSideS ?? null,
          }
        : x,
    );
    return { ...e, sets };
  });
}

function addSet(
  s: WorkoutState,
  exercise: number,
  id: string,
  plan?: SetPlan,
): WorkoutState {
  return mapExercise(s, exercise, (e) => ({
    ...e,
    sets: [...e.sets, newSet(id, e.sets.length + 1, plan)],
  }));
}

/** First side of a per-side timed set done: keep its hold and start the second side's get-ready. */
function finishSide(
  s: WorkoutState,
  a: Extract<WorkoutAction, { type: 'finishSide' }>,
): WorkoutState {
  return mapExercise(s, a.exercise, (e) => {
    const i = e.sets.findIndex(
      (x) => x.startedAt != null && x.completedAt == null,
    );
    if (i < 0 || e.sets[i]!.sideOneDoneAt != null) return e; // repeat tap: keep the first
    return {
      ...e,
      sets: e.sets.map((x, j) =>
        j === i ? { ...x, durationS: a.durationS, sideOneDoneAt: a.now } : x,
      ),
    };
  });
}

type ExerciseAction = Extract<
  WorkoutAction,
  { type: 'swapExercise' | 'skipExercise' | 'addSet' | 'finishSide' }
>;

/** Edits to the exercise list (kept apart so the reducer stays simple). */
function exerciseAction(s: WorkoutState, a: ExerciseAction): WorkoutState {
  switch (a.type) {
    case 'swapExercise':
      return mapExercise(s, a.exercise, (e) => ({
        ...e,
        exercise: a.to,
        swappedFrom: e.swappedFrom ?? e.exercise,
      }));
    case 'skipExercise':
      return mapExercise(s, a.exercise, (e) => ({ ...e, skipped: true }));
    case 'addSet':
      return addSet(s, a.exercise, a.id, a.plan);
    case 'finishSide':
      return finishSide(s, a);
  }
}

export function workoutReducer(
  s: WorkoutState,
  a: WorkoutAction,
): WorkoutState {
  switch (a.type) {
    case 'startSet':
      return startSet(s, a.exercise, a.now);
    case 'logSet':
      return logSet(s, a);
    case 'startRest': {
      // Rest belongs to the exercise whose set was completed last.
      const last = lastCompleted(s);
      return last < 0
        ? s
        : { ...s, rest: { ...startRest(a.now, a.durationS), exercise: last } };
    }
    case 'skipRest':
      return { ...s, rest: null };
    case 'adjustRest':
      return s.rest ? { ...s, rest: adjust(s.rest, a.deltaMs) } : s;
    case 'finish':
      return { ...s, endedAt: a.now, rest: null };
    default:
      return exerciseAction(s, a);
  }
}

/** Index of the exercise holding the most recently completed set; -1 if none. */
function lastCompleted(s: WorkoutState): number {
  let best = -1;
  let at = -Infinity;
  s.exercises.forEach((e, i) =>
    e.sets.forEach((x) => {
      if (x.completedAt != null && x.completedAt >= at) {
        at = x.completedAt;
        best = i;
      }
    }),
  );
  return best;
}

export interface TimedHold {
  /** First side (or the only hold), seconds. */
  durationS: number;
  /** Second side of a per-side set, seconds; null otherwise. */
  durationOtherSideS: number | null;
}

/** The logSet action that completes a timed set (no reps, no weight). */
export function timedLog(
  exercise: number,
  now: number,
  hold: TimedHold,
): Extract<WorkoutAction, { type: 'logSet' }> {
  return {
    type: 'logSet',
    exercise,
    now,
    reps: null,
    weightKg: null,
    rpe: null,
    durationS: hold.durationS,
    durationOtherSideS: hold.durationOtherSideS,
  };
}
