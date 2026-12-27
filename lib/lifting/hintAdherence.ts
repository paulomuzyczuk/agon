// Did the athlete follow the progression hint that was shown? (MZY-523.) The
// hint is stored on the set when it is logged (hint_weight_kg / hint_reps) so
// adherence can be analysed later. Pure.

export type Adherence = 'followed' | 'lower' | 'higher' | 'no_hint';

export interface HintedSet {
  weightKg: number | null;
  reps: number | null;
  hintWeightKg: number | null;
  hintReps: number | null;
}

/**
 * followed — at least the hinted weight AND at least the hinted reps.
 * higher   — heavier than the hint but short of the hinted reps.
 * lower    — anything else below the hint.
 * no_hint  — nothing to compare (no hint shown, or the set has no weight/reps,
 *            e.g. a timed set).
 */
export function classifyAdherence(s: HintedSet): Adherence {
  if (
    s.hintWeightKg == null ||
    s.hintReps == null ||
    s.weightKg == null ||
    s.reps == null
  )
    return 'no_hint';
  if (s.weightKg >= s.hintWeightKg && s.reps >= s.hintReps) return 'followed';
  return s.weightKg > s.hintWeightKg ? 'higher' : 'lower';
}

export interface AdherenceSummary {
  followed: number;
  /** Sets that had a hint to follow (everything but no_hint). */
  hinted: number;
}

/** "Hints followed x/y" for the summary screen. */
export function summarizeAdherence(sets: HintedSet[]): AdherenceSummary {
  const classes = sets.map(classifyAdherence);
  return {
    followed: classes.filter((c) => c === 'followed').length,
    hinted: classes.filter((c) => c !== 'no_hint').length,
  };
}
