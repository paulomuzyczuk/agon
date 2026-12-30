// Comparing a derived moving flag with Strava's real one (MZY-218): per-sample agreement and
// confirmed-stop recall and precision. Split from lib/movingTime.ts (MZY-211); the confirmed-stop
// rule itself stays there.

import { findConfirmedStops, MIN_STOP_S } from './movingTime';

export interface MovingFlagComparison {
  totalSamples: number;
  /** Both flags agree (moving or stopped). */
  agreeingSamples: number;
  truePositive: number; // both moving
  trueNegative: number; // both stopped
  falsePositive: number; // derived says stopped, real (Strava) says moving
  falseNegative: number; // derived says moving, real (Strava) says stopped
}

/**
 * Per-sample agreement between a derived flag and Strava's real one (treated
 * as ground truth). Null (unknown) is treated as moving on both sides, same
 * convention as the rest of this module. Returns null when lengths mismatch
 * or the arrays are empty.
 */
export function compareMovingFlags(
  derived: Array<boolean | null>,
  real: Array<boolean | null>,
): MovingFlagComparison | null {
  const n = derived.length;
  if (n === 0 || real.length !== n) return null;

  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < n; i++) {
    const d = derived[i] !== false;
    const r = real[i] !== false;
    if (d && r) tp++;
    else if (!d && !r) tn++;
    else if (!d && r) fp++;
    else fn++;
  }
  return {
    totalSamples: n,
    agreeingSamples: tp + tn,
    truePositive: tp,
    trueNegative: tn,
    falsePositive: fp,
    falseNegative: fn,
  };
}

export interface ConfirmedStopComparison {
  /** Confirmed stops in the real (Strava) flag. */
  realStops: number;
  /** Confirmed stops in the derived flag. */
  derivedStops: number;
  /** Real stops with an overlapping derived stop — recall = matchedReal / realStops. */
  matchedReal: number;
  /** Derived stops with an overlapping real stop — precision = matchedDerived / derivedStops. */
  matchedDerived: number;
}

/** Whether two [start, end) sample-index ranges overlap. */
function rangesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Compares two moving flags at the level that actually matters for net-time
 * correction: confirmed (>= minStopS) stops, not raw samples. A real stop
 * counts as detected if ANY derived stop overlaps its index range, and vice
 * versa — this is deliberately lenient on exact boundaries (a stop found a
 * couple of samples early/late still means the correction would have fired),
 * while still penalizing a real stop missed entirely or a derived stop that
 * doesn't correspond to anything Strava flagged.
 */
export function compareConfirmedStops(
  timeS: number[],
  derived: Array<boolean | null>,
  real: Array<boolean | null>,
  minStopS: number = MIN_STOP_S,
): ConfirmedStopComparison {
  const realStops = findConfirmedStops(timeS, real, minStopS);
  const derivedStops = findConfirmedStops(timeS, derived, minStopS);

  const matchedReal = realStops.filter((r) =>
    derivedStops.some((d) =>
      rangesOverlap(r.stopStart, r.resumeIdx, d.stopStart, d.resumeIdx),
    ),
  ).length;
  const matchedDerived = derivedStops.filter((d) =>
    realStops.some((r) =>
      rangesOverlap(d.stopStart, d.resumeIdx, r.stopStart, r.resumeIdx),
    ),
  ).length;

  return {
    realStops: realStops.length,
    derivedStops: derivedStops.length,
    matchedReal,
    matchedDerived,
  };
}
