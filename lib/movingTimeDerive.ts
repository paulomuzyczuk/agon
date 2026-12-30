// In-house moving-flag derivation (MZY-218): per-sample moving/stopped flags from speed or
// cadence, for sources that carry no flag of their own. Split from lib/movingTime.ts, which
// holds the confirmed-stop rules these flags feed into (MZY-211).

/**
 * Speed (m/s) below which a sample is considered stopped. Calibrated
 * 2026-09-05 against the 52 runs with real Strava `moving` data
 * (`pnpm dm:backfill`'s threshold sweep): 1.0 m/s (~3.6 km/h, at/below a slow
 * walk) gave the best confirmed-stop F1 (0.98 — recall 97.9%, precision
 * 97.7%), clearly ahead of lower thresholds (0.6 m/s: F1 0.93, recall only
 * 86.7% — misses real stops) and 1.2 m/s (F1 0.90 — precision drops to 82.8%,
 * starts flagging genuine slow jogging as stopped).
 */
export const DEFAULT_STOP_SPEED_MPS = 1.0;

export interface DeriveMovingOptions {
  /** Speed threshold (m/s) below which a sample is flagged stopped. Default DEFAULT_STOP_SPEED_MPS. */
  stopSpeedMps?: number;
}

/**
 * Per-sample moving flag derived from instantaneous speed (distance/time
 * between consecutive samples). The first sample has no prior point to
 * compute a speed from and defaults to moving (consistent with the
 * unknown-means-moving convention used elsewhere in this module). Returns
 * null for too-short or mismatched-length input.
 *
 * Known limitation (MZY-218): across a recording gap the only speed there is
 * is the gap's average, so the post-gap sample is judged on it. Checked
 * against every >10 s gap in the local data (115, all Strava): this agrees
 * with Strava's own flag on 114. The one miss (2026-07-26, a 1898 s walk at
 * 1.03 m/s, Strava: stopped) is indistinguishable in the stream from gaps
 * Strava counts as moving (2026-08-08: 33 s at 1.1 m/s) — Strava's call there
 * reflects its recorder's pause state, which no stream carries. Deliberately
 * left unfixed rather than fitted to two data points.
 */
export function deriveMovingFlags(
  timeS: number[],
  distanceM: number[],
  opts: DeriveMovingOptions = {},
): boolean[] | null {
  const stopSpeedMps = opts.stopSpeedMps ?? DEFAULT_STOP_SPEED_MPS;
  const n = timeS.length;
  if (n < 2 || distanceM.length !== n) return null;

  const flags = new Array<boolean>(n);
  flags[0] = true;
  for (let k = 1; k < n; k++) {
    const dt = timeS[k]! - timeS[k - 1]!;
    if (dt <= 0) {
      flags[k] = flags[k - 1]!; // no time info for this sample — inherit
      continue;
    }
    const dd = Math.max(0, distanceM[k]! - distanceM[k - 1]!);
    flags[k] = dd / dt >= stopSpeedMps;
  }
  return flags;
}

// ── Cadence-derived moving flag (independent second opinion) ───────────────
// deriveMovingFlags (above) and Strava's own real `moving` flag both ultimately
// come from the SAME underlying signal — GPS-derived speed/position — so
// agreement between them isn't fully independent evidence; it just means two
// algorithms looked at the same raw track and reached similar conclusions.
// Cadence is mechanically unrelated: it's the accelerometer-measured stride
// rate, with no dependency on GPS position, speed smoothing, or distance
// calculation at all. Built deliberately WITHOUT reference to Strava's flag —
// the threshold below comes only from the cadence data's own distribution
// (a real gap between near-zero and running-cadence samples), so a comparison
// against both the speed-based method AND Strava's flag afterward is a
// genuine cross-check, not a rerun of the same idea calibrated the same way.
//
// Coverage caveat: cadence is only present on some Strava-sourced streams
// (24 of 52 in the live dataset) and the one Strava GPX export attached so
// far — Fitbit and most Google Health streams don't carry it at all.
//
// Signal-quality caveat: the athlete runs with a cellphone, not a wrist/foot
// sensor, so this cadence is whatever the phone's accelerometer picks up
// wherever it's carried (pocket/armband/hand) — much more loosely coupled to
// actual stride motion than a wrist-worn watch. Read comparisons against this
// signal with that in mind; see docs/methodology-log.md (2026-09-05) for the
// full cross-check and its unresolved noise-vs-genuine-difference question.

/**
 * Cadence (steps/min, one-foot convention — matches Garmin/Strava's `cad`
 * field) below which a sample is considered stopped. Picked from the live
 * dataset's own cadence histogram (110,889 samples across every stream that
 * has one): a sharp natural gap between a 0-9 spm cluster (2,544 samples —
 * genuinely stationary) and everything else (only 13 samples at 10-19 spm,
 * then a continuous ramp into the dominant 70-89 spm running cadence,
 * 100,000+ samples) — NOT calibrated against Strava's `moving` flag at all.
 */
export const DEFAULT_STOP_CADENCE_SPM = 15;

/**
 * Cadence (steps/min, BOTH-FEET total — Fitbit's `steps.count`, NOT the
 * one-foot convention DEFAULT_STOP_CADENCE_SPM uses) below which a Fitbit-wrist
 * sample is considered stopped. Picked from the Fitbit-wrist dataset's OWN
 * value distribution (`pnpm fc:backfill`, 50,740 covered samples across the 13
 * runs meeting the coverage gate): a clean gap with ZERO samples between 45-49
 * spm (60 samples) and 60-64 spm (180 samples) — the same "real gap between a
 * near-zero cluster and the running-cadence ramp" shape as
 * DEFAULT_STOP_CADENCE_SPM's calibration, just at roughly double the value
 * (expected: Fitbit counts both feet, the phone convention counts one). NOT
 * tuned against Strava's flag. See docs/methodology-log.md (2026-09-05,
 * "Fitbit-wrist cadence") for the full histogram and the coverage caveats
 * that limit which runs this can be evaluated on at all.
 */
export const DEFAULT_STOP_FITBIT_CADENCE_SPM = 50;

export interface DeriveMovingFromCadenceOptions {
  /** Cadence threshold (spm) below which a sample is flagged stopped. Default DEFAULT_STOP_CADENCE_SPM. */
  stopCadenceSpm?: number;
}

/**
 * Per-sample moving flag derived directly from cadence — no speed, distance,
 * or GPS involved at all. Null cadence (sensor dropout) defaults to moving,
 * same unknown-means-moving convention as the rest of this module. Returns
 * null for too-short or mismatched-length input.
 */
export function deriveMovingFlagsFromCadence(
  timeS: number[],
  cadence: Array<number | null>,
  opts: DeriveMovingFromCadenceOptions = {},
): boolean[] | null {
  const stopCadenceSpm = opts.stopCadenceSpm ?? DEFAULT_STOP_CADENCE_SPM;
  const n = timeS.length;
  if (n < 2 || cadence.length !== n) return null;
  return cadence.map((c) => c == null || c >= stopCadenceSpm);
}
