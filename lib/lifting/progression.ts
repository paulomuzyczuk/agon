// Double progression for the progress hints (MZY-523). Work inside the rep
// range first; when every set reaches the top of the range at a sustainable
// effort, add weight and start the range again. Pure; the hint is computed on
// the device from the replica's history and stored on the set it was shown for.

export interface WorkingSet {
  weightKg: number;
  reps: number;
  rpe: number | null;
}

export interface ProgressionInput {
  /** Working sets (no warm-ups) of the previous sessions for this exercise, most recent session first. */
  history: WorkingSet[][];
  repMin: number;
  repMax: number;
  /** Smallest weight step for this exercise; null = bodyweight/rep-only progression. */
  incrementKg: number | null;
}

export type ProgressionReason =
  | 'reached_top' // every set hit repMax at RPE <= 9: add weight
  | 'add_rep' // same weight, one more rep
  | 'hold_hard' // at the top but too hard (RPE > 9) and no step to add
  | 'below_min_twice'; // a set under repMin in two sessions in a row: back off

export interface Hint {
  weightKg: number;
  reps: number;
  reason: ProgressionReason;
}

/** The effort above which hitting the top of the range does not earn more weight. */
export const MAX_RPE_TO_PROGRESS = 9;

const round05 = (kg: number): number => Math.round(kg * 2) / 2;

function workingWeight(sets: WorkingSet[]): number {
  return Math.max(...sets.map((s) => s.weightKg));
}

/** Sets done at the session's working weight (lighter back-off sets don't count). */
function topSets(sets: WorkingSet[]): WorkingSet[] {
  const w = workingWeight(sets);
  return sets.filter((s) => s.weightKg === w);
}

function belowMin(sets: WorkingSet[], repMin: number): boolean {
  return topSets(sets).some((s) => s.reps < repMin);
}

function reachedTop(sets: WorkingSet[], repMax: number): boolean {
  return topSets(sets).every(
    (s) => s.reps >= repMax && (s.rpe == null || s.rpe <= MAX_RPE_TO_PROGRESS),
  );
}

/** The suggestion for the next session, or null with no history to go on. */
export function nextHint(input: ProgressionInput): Hint | null {
  const { repMin, repMax, incrementKg } = input;
  const sessions = input.history.filter((s) => s.length > 0);
  const last = sessions[0];
  if (!last) return null;
  const weight = workingWeight(last);
  const prev = sessions[1];

  if (
    incrementKg != null &&
    prev &&
    belowMin(last, repMin) &&
    belowMin(prev, repMin)
  )
    return {
      weightKg: round05(Math.max(0, weight - incrementKg)),
      reps: repMin,
      reason: 'below_min_twice',
    };

  if (reachedTop(last, repMax)) {
    if (incrementKg == null)
      return { weightKg: round05(weight), reps: repMax, reason: 'hold_hard' };
    return {
      weightKg: round05(weight + incrementKg),
      reps: repMin,
      reason: 'reached_top',
    };
  }

  const lowest = Math.min(...topSets(last).map((s) => s.reps));
  const topButHard = lowest >= repMax;
  return {
    weightKg: round05(weight),
    reps: topButHard ? repMax : Math.min(repMax, Math.max(repMin, lowest + 1)),
    reason: topButHard ? 'hold_hard' : 'add_rep',
  };
}
