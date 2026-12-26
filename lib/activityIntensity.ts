// Intensity label for a suggested activity title ("Easy", "Low Tempo", …),
// derived from the recorded effort. Pure and DB-free (unit-tested).
//
// Source preference, so a title ALWAYS gets an intensity:
//   1. average heart rate, as a fraction of heart-rate reserve (Karvonen — the
//      same anchors Relative Effort uses);
//   2. perceived effort (1–10), when there is no HR;
//   3. an HR estimated from average speed, using the athlete's own
//      speed→HR line (least squares over their activities that have a real HR).

import { hrReserveFraction, type HrAnchors } from './relativeEffort';

export type Intensity =
  'Recovery' | 'Easy' | 'Low Tempo' | 'High Tempo' | 'Threshold' | 'Max Effort';

/** Upper bound (exclusive) of each heart-rate-reserve band, low → high. */
const HRR_BANDS: ReadonlyArray<readonly [number, Intensity]> = [
  [0.5, 'Recovery'],
  [0.65, 'Easy'],
  [0.75, 'Low Tempo'],
  [0.85, 'High Tempo'],
  [0.92, 'Threshold'],
];

export function intensityFromHrReserve(fraction: number): Intensity {
  return HRR_BANDS.find(([max]) => fraction < max)?.[1] ?? 'Max Effort';
}

/** Perceived effort 1–10 → label (RPE has no HR to anchor on). */
export function intensityFromPerceivedEffort(rpe: number): Intensity {
  if (rpe <= 2) return 'Recovery';
  if (rpe <= 4) return 'Easy';
  if (rpe <= 6) return 'Low Tempo';
  if (rpe <= 7) return 'High Tempo';
  if (rpe <= 9) return 'Threshold';
  return 'Max Effort';
}

/** avg HR ≈ intercept + slope · speed(km/h), fitted on the athlete's data. */
export interface SpeedHrFit {
  slope: number;
  intercept: number;
}

export interface IntensityContext extends HrAnchors {
  /** Per activity type; null when there is too little data to fit a line. */
  speedHrFit: SpeedHrFit | null;
}

export interface EffortData {
  avgHr: number | null;
  perceivedEffort: number | null;
  /** Average speed over the whole activity, km/h. */
  speedKmh: number | null;
}

/** The label used when nothing at all can be inferred (never in practice). */
const FALLBACK: Intensity = 'Easy';

export function suggestIntensity(
  e: EffortData,
  ctx: IntensityContext,
): Intensity {
  if (e.avgHr != null && e.avgHr > 0) {
    return intensityFromHrReserve(hrReserveFraction(e.avgHr, ctx));
  }
  if (e.perceivedEffort != null) {
    return intensityFromPerceivedEffort(e.perceivedEffort);
  }
  if (e.speedKmh != null && ctx.speedHrFit) {
    const hr = ctx.speedHrFit.intercept + ctx.speedHrFit.slope * e.speedKmh;
    return intensityFromHrReserve(hrReserveFraction(hr, ctx));
  }
  return FALLBACK;
}
