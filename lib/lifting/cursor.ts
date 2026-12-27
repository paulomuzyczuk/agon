import type { WorkoutState } from './workoutState';

// Where the athlete is in a workout (MZY-524): the first set not yet logged in
// the first exercise that is not skipped. Derived from the state, never stored,
// so it is right after a reload or a resume. Pure.

export interface Cursor {
  exercise: number;
  set: number;
}

export function currentCursor(s: WorkoutState): Cursor | null {
  for (const [exercise, e] of s.exercises.entries()) {
    if (e.skipped) continue;
    const set = e.sets.findIndex((x) => x.completedAt == null);
    if (set >= 0) return { exercise, set };
  }
  return null;
}

/** Sets still to log across the workout (skipped exercises excluded). */
export function setsRemaining(s: WorkoutState): number {
  return s.exercises
    .filter((e) => !e.skipped)
    .reduce(
      (n, e) => n + e.sets.filter((x) => x.completedAt == null).length,
      0,
    );
}

export type Segment = 'done' | 'skipped' | 'todo';

/** One segment per exercise for the progress bar. */
export function segments(s: WorkoutState): Segment[] {
  return s.exercises.map((e) => {
    if (e.skipped) return 'skipped';
    return e.sets.every((x) => x.completedAt != null) ? 'done' : 'todo';
  });
}
