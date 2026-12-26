import { z } from 'zod';

// Average-HR import from the athlete's "Event Logging" › "Cardio" sheet
// (MZY-519). The sheet is exported by hand to a gitignored local JSON
// (data/cardio-sheet.local.json, the same file import-cardio-comments reads) —
// personal comments never enter the repo. Pure half, unit-tested; the DB half is
// scripts/import-sheet-hr.ts.

export const SheetRowSchema = z.object({
  /** Athlete-local date of the run, YYYY-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  distanceKm: z.number().positive(),
  avgHr: z.number().int().positive().nullable(),
  comment: z.string().nullable().optional(),
  /** Moving time as "hh:mm:ss". */
  time: z
    .string()
    .regex(/^\d{1,2}:\d{2}:\d{2}$/)
    .optional(),
  tempC: z.number().nullable().optional(),
  humidityPct: z.number().nullable().optional(),
});
export type SheetRow = z.infer<typeof SheetRowSchema>;

export const SheetExportSchema = z.object({ rows: z.array(SheetRowSchema) });

/** A run the matcher may fill: no average HR yet. */
export interface FillableRun {
  id: string;
  /** Athlete-local date. */
  date: string;
  distanceKm: number;
}

/** Sheet and stored distance may differ by rounding or a GPS re-count. */
export const DISTANCE_TOLERANCE_KM = 0.3;

export type SheetHrAction = 'fill' | 'skip_no_hr' | 'no_match';

export interface SheetHrPlan {
  row: SheetRow;
  action: SheetHrAction;
  runId?: string;
  distDeltaKm?: number;
  /** The sheet's own comment says the value is an estimate. */
  estimated: boolean;
}

/** The sheet flags guessed values in its comment column ("HR … was estimated"). */
export const isEstimatedComment = (comment: string | null | undefined) =>
  /estimat/i.test(comment ?? '');

/** Whole days from `a` to `b` (YYYY-MM-DD, calendar arithmetic). */
function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/**
 * The sheet sometimes logs a late-evening run under the next day. An adjacent
 * day only counts when the distance agrees almost exactly.
 */
export const ADJACENT_DAY_TOLERANCE_KM = 0.05;

/** Whether `run` can be the run behind `row`, and how far off its distance is. */
function candidate(row: SheetRow, run: FillableRun, tolerance: number) {
  const days = Math.abs(dayDiff(row.date, run.date));
  const delta = Math.abs(run.distanceKm - row.distanceKm);
  const limit = days === 0 ? tolerance : ADJACENT_DAY_TOLERANCE_KM;
  return days <= 1 && delta <= limit ? delta : null;
}

/**
 * Matches every sheet row to the nearest-distance run of its date (or, for a
 * near-exact distance, the adjacent day) among the runs with no HR. A run is
 * claimed once, so two sheet rows on one day cannot fill the same run. Rows
 * without an HR, or with no run within tolerance, are reported and left alone
 * — nothing is guessed.
 */
export function planSheetHr(
  rows: SheetRow[],
  runs: FillableRun[],
  tolerance: number = DISTANCE_TOLERANCE_KM,
): SheetHrPlan[] {
  const claimed = new Set<string>();
  return rows.map((row) => {
    const estimated = isEstimatedComment(row.comment);
    if (row.avgHr == null) return { row, action: 'skip_no_hr', estimated };
    let best: FillableRun | null = null;
    let bestDelta = Infinity;
    for (const run of runs) {
      if (claimed.has(run.id)) continue;
      const delta = candidate(row, run, tolerance);
      if (delta !== null && delta < bestDelta) {
        best = run;
        bestDelta = delta;
      }
    }
    if (!best) return { row, action: 'no_match', estimated };
    claimed.add(best.id);
    return {
      row,
      action: 'fill',
      runId: best.id,
      distDeltaKm: bestDelta,
      estimated,
    };
  });
}

/** "00:53:11" → 3191 seconds. */
export function sheetTimeToSeconds(time: string): number {
  const [h, m, sec] = time.split(':').map(Number);
  return h! * 3600 + m! * 60 + sec!;
}

/** What a sheet row becomes as a stored run (MZY-520). */
export interface SheetRun {
  date: string;
  distanceKm: number;
  durationS: number;
  avgPaceSPerKm: number;
  avgHr: number | null;
  avgHrEstimated: boolean;
  tempC: number | null;
  humidityPct: number | null;
  /** Idempotency key (with source 'manual'): re-running adds nothing. */
  externalId: string;
}

/**
 * A sheet row as a run, for one the athlete confirms was real but no source
 * recorded. The sheet has no start time, so the run is dated, not timed.
 * Throws when the row lacks its moving time.
 */
export function sheetRowToRun(row: SheetRow): SheetRun {
  if (!row.time) {
    throw new Error(
      `sheetRowToRun: ${row.date} ${row.distanceKm} km has no moving time in the sheet`,
    );
  }
  const durationS = sheetTimeToSeconds(row.time);
  return {
    date: row.date,
    distanceKm: row.distanceKm,
    durationS,
    avgPaceSPerKm: Math.round((durationS / row.distanceKm) * 100) / 100,
    avgHr: row.avgHr,
    avgHrEstimated: isEstimatedComment(row.comment),
    tempC: row.tempC ?? null,
    humidityPct: row.humidityPct ?? null,
    externalId: `sheet-${row.date}-${row.distanceKm.toFixed(2)}`,
  };
}
