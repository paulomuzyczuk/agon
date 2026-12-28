import { mdTable } from './curated';
import { readQuery } from './readonlyDb';
import {
  buildHistory,
  fmtDuration,
  fmtSignedDuration,
  type SnapshotRow,
} from '../../lib/racePredictionHistory';

// Race-prediction history for the MCP layer and Ask Agon (MZY-645), read from the
// weekly snapshots through the read-only pool.

interface Row {
  snapshot_date: string;
  label: string;
  distance_m: number;
  predicted_s: number;
  low_s: number;
  high_s: number;
  extrapolated: boolean;
  reconstructed: boolean;
}

async function snapshotRows(weeks: number): Promise<SnapshotRow[]> {
  const rows = await readQuery<Row>(
    `SELECT to_char(snapshot_date,'YYYY-MM-DD') AS snapshot_date, label, distance_m,
            predicted_s, low_s, high_s, extrapolated, reconstructed
       FROM public.race_prediction_snapshots
      WHERE snapshot_date >= (SELECT COALESCE(max(snapshot_date), CURRENT_DATE) - ($1::int * 7)
                                FROM public.race_prediction_snapshots)
      ORDER BY snapshot_date, distance_m`,
    [Math.min(Math.max(Math.floor(weeks), 1), 104)],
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

/** Latest weekly prediction per distance and how it moved (negative = faster). */
export async function racePredictionChanges(): Promise<string> {
  const series = buildHistory(await snapshotRows(8));
  if (series.length === 0) return '_no weekly snapshots yet_';
  return mdTable(
    [
      'distance',
      'week of',
      'predicted',
      'vs last week',
      'vs 4 weeks ago',
      'extrapolated',
    ],
    series.map((s) => [
      s.label,
      s.latest.date,
      fmtDuration(s.latest.predictedS),
      s.changeVsLastWeekS === null
        ? 'no snapshot'
        : fmtSignedDuration(s.changeVsLastWeekS),
      s.changeVs4WeeksS === null
        ? 'no snapshot'
        : fmtSignedDuration(s.changeVs4WeeksS),
      s.extrapolated ? 'yes (rough guide)' : 'no',
    ]),
  );
}

/** Every weekly snapshot (newest first), optionally for one distance label. */
export async function racePredictionHistory(
  weeks = 12,
  label?: string,
): Promise<string> {
  const all = (await snapshotRows(weeks)).filter(
    (r) => !label || r.label.toLowerCase() === label.toLowerCase(),
  );
  if (all.length === 0) return '_no weekly snapshots yet_';
  return mdTable(
    ['week of', 'distance', 'predicted', 'band', 'reconstructed'],
    [...all]
      .sort(
        (a, b) =>
          b.snapshotDate.localeCompare(a.snapshotDate) ||
          a.distanceM - b.distanceM,
      )
      .map((r) => [
        r.snapshotDate,
        r.label,
        fmtDuration(r.predictedS),
        `${fmtDuration(r.lowS)} to ${fmtDuration(r.highS)}`,
        r.reconstructed ? 'yes' : 'no',
      ]),
  );
}
