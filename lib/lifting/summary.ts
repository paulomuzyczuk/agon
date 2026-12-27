import { bestE1RM, totalVolumeLoad } from '../liftProgression';
import { summarizeAdherence } from './hintAdherence';
import type { WorkoutState } from './workoutState';

// The summary screen's numbers (MZY-524), from the finished workout state. Pure.

export interface WorkoutSummary {
  durationMin: number;
  setsLogged: number;
  /** Sum of weight x reps over logged rep sets, kg. */
  volumeKg: number;
  avgRpe: number | null;
  /** Mean measured rest across sets that have one, seconds. */
  avgRestS: number | null;
  /** Mean prescribed rest for those same sets, seconds. */
  prescribedRestS: number | null;
  hintsFollowed: number;
  hintsShown: number;
  /** Exercises whose best e1RM today beats everything before. */
  newBests: string[];
}

const mean = (xs: number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * @param prescribedRestS prescribed rest per exercise, index-aligned with state.exercises
 * @param priorBestE1RM best e1RM before today per exercise name (absent = no history)
 */
export function summarizeWorkout(
  state: WorkoutState,
  prescribedRestS: number[],
  priorBestE1RM: Record<string, number | null>,
): WorkoutSummary {
  const end = state.endedAt ?? state.startedAt;
  const done = state.exercises.map((e) => ({
    e,
    sets: e.sets.filter((s) => s.completedAt != null),
  }));
  const all = done.flatMap((d) => d.sets);
  const rep = all.filter((s) => s.reps != null && s.weightKg != null);
  const rested = done.flatMap((d, i) =>
    d.sets
      .filter((s) => s.restS != null)
      .map((s) => ({ s, p: prescribedRestS[i] ?? 0 })),
  );
  const adherence = summarizeAdherence(
    all.map((s) => ({
      weightKg: s.weightKg,
      reps: s.reps,
      hintWeightKg: s.hintWeightKg,
      hintReps: s.hintReps,
    })),
  );
  const newBests = done
    .filter((d) => d.sets.length > 0)
    .filter((d) => {
      const today = bestE1RM(
        d.sets
          .filter((s) => s.reps != null && s.weightKg != null)
          .map((s) => ({ weightKg: s.weightKg!, reps: s.reps! })),
      );
      const before = priorBestE1RM[d.e.exercise];
      return today != null && before != null && today > before;
    })
    .map((d) => d.e.exercise);
  return {
    durationMin: Math.max(1, Math.round((end - state.startedAt) / 60_000)),
    setsLogged: all.length,
    volumeKg: Math.round(
      totalVolumeLoad(
        rep.map((s) => ({ weightKg: s.weightKg!, reps: s.reps! })),
      ),
    ),
    avgRpe: mean(all.filter((s) => s.rpe != null).map((s) => s.rpe!)),
    avgRestS: mean(rested.map((r) => r.s.restS!)),
    prescribedRestS: mean(rested.map((r) => r.p)),
    hintsFollowed: adherence.followed,
    hintsShown: adherence.hinted,
    newBests,
  };
}
