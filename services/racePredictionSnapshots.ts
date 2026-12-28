import { query } from './db';
import type {
  RacePrediction,
  RiegelFit,
  VdotReference,
} from '../lib/racePrediction';
import type { SnapshotRow } from '../lib/racePredictionHistory';

// DB access for the weekly race-prediction snapshots (MZY-645). The week maths is
// pure (lib/racePredictionHistory.ts). Both inserts use ON CONFLICT DO NOTHING: the
// first write of a (week, distance) wins and a later fit never rewrites history.

/** Copy the CURRENT predictions into the week starting `weekStart` (a Monday).
 *  Returns how many rows were new (0 when this week was already snapshotted). */
export async function snapshotCurrentPredictions(
  weekStart: string,
): Promise<number> {
  const res = await query(
    `INSERT INTO public.race_prediction_snapshots
       (snapshot_date, label, distance_m, predicted_s, low_s, high_s, riegel_self_s,
        vdot_s, extrapolated, fit_k, fit_r2, n_pairs, ref_vdot, reconstructed)
     SELECT $1::date, label, distance_m, predicted_s, low_s, high_s, riegel_self_s,
            vdot_s, extrapolated, fit_k, fit_r2, n_pairs, ref_vdot, false
       FROM public.race_predictions
     ON CONFLICT (snapshot_date, label) DO NOTHING`,
    [weekStart],
  );
  return res.rowCount ?? 0;
}

/** Insert a week recomputed from the efforts known at the time, flagged as such. */
export async function insertReconstructedWeek(
  weekStart: string,
  predictions: RacePrediction[],
  fit: RiegelFit,
  vdotRef: VdotReference | null,
): Promise<number> {
  let added = 0;
  for (const p of predictions) {
    const res = await query(
      `INSERT INTO public.race_prediction_snapshots
         (snapshot_date, label, distance_m, predicted_s, low_s, high_s, riegel_self_s,
          vdot_s, extrapolated, fit_k, fit_r2, n_pairs, ref_vdot, reconstructed)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,true)
       ON CONFLICT (snapshot_date, label) DO NOTHING`,
      [
        weekStart,
        p.label,
        p.distanceM,
        p.predictedS,
        p.lowS,
        p.highS,
        p.riegelSelfS,
        p.vdotS,
        p.extrapolated,
        fit.k,
        fit.r2,
        fit.n,
        vdotRef?.vdot ?? null,
      ],
    );
    added += res.rowCount ?? 0;
  }
  return added;
}

/** Date of the first best effort on record (the earliest week worth reconstructing). */
export async function earliestEffortDate(): Promise<string | null> {
  const { rows } = await query<{ d: string | null }>(
    `SELECT to_char(min(achieved_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS d FROM public.run_best_efforts`,
  );
  return rows[0]?.d ?? null;
}

/** Distinct runs that contributed a best effort before `asOf` (exclusive): how much
 *  independent evidence a reconstructed week would rest on. One long run alone yields
 *  many distance buckets, so the pair count says little about it. */
export async function countEffortRuns(asOf: string): Promise<number> {
  const { rows } = await query<{ n: string }>(
    `SELECT count(DISTINCT run_id)::text AS n FROM public.run_best_efforts WHERE achieved_at < $1::date`,
    [asOf],
  );
  return Number(rows[0]?.n ?? 0);
}

interface DbRow {
  snapshot_date: string;
  label: string;
  distance_m: number;
  predicted_s: number;
  low_s: number;
  high_s: number;
  extrapolated: boolean;
  reconstructed: boolean;
}

/** The newest `weeks` weekly snapshots, all distances. */
export async function loadSnapshotRows(weeks: number): Promise<SnapshotRow[]> {
  const { rows } = await query<DbRow>(
    `SELECT to_char(snapshot_date, 'YYYY-MM-DD') AS snapshot_date, label, distance_m,
            predicted_s, low_s, high_s, extrapolated, reconstructed
       FROM public.race_prediction_snapshots
      WHERE snapshot_date >= (
              SELECT COALESCE(max(snapshot_date), CURRENT_DATE) - ($1::int * 7)
                FROM public.race_prediction_snapshots)
      ORDER BY snapshot_date, distance_m`,
    [Math.max(1, Math.floor(weeks))],
  );
  return rows.map((r) => ({
    snapshotDate: r.snapshot_date,
    label: r.label,
    distanceM: r.distance_m,
    predictedS: r.predicted_s,
    lowS: r.low_s,
    highS: r.high_s,
    extrapolated: r.extrapolated,
    reconstructed: r.reconstructed,
  }));
}
