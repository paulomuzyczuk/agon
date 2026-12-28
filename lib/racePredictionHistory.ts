// Pure maths for the weekly race-prediction history (MZY-645): the Monday of a week,
// the list of weeks to reconstruct, and per-distance series with the change since last
// week and four weeks ago. No database, no clock: every date comes in as `YYYY-MM-DD`.

const DAY_MS = 86_400_000;

const toMs = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const toISO = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The Monday (ISO week start) of the week containing `dateISO`. */
export function mondayOf(dateISO: string): string {
  const ms = toMs(dateISO);
  if (Number.isNaN(ms)) throw new Error(`mondayOf: invalid date '${dateISO}'`);
  const isoDow = ((new Date(ms).getUTCDay() + 6) % 7) + 1; // Mon=1 .. Sun=7
  return toISO(ms - (isoDow - 1) * DAY_MS);
}

/** Every Monday from the week of `fromISO` to the week of `toISO`, inclusive. */
export function weekStarts(fromISO: string, toISOStr: string): string[] {
  const out: string[] = [];
  for (
    let m = toMs(mondayOf(fromISO));
    m <= toMs(mondayOf(toISOStr));
    m += 7 * DAY_MS
  ) {
    out.push(toISO(m));
  }
  return out;
}

export interface SnapshotRow {
  snapshotDate: string;
  label: string;
  distanceM: number;
  predictedS: number;
  lowS: number;
  highS: number;
  extrapolated: boolean;
  reconstructed: boolean;
}

export interface HistoryPoint {
  date: string;
  predictedS: number;
  lowS: number;
  highS: number;
  reconstructed: boolean;
}

export interface HistorySeries {
  label: string;
  distanceM: number;
  extrapolated: boolean;
  points: HistoryPoint[];
  latest: HistoryPoint;
  /** Latest minus the snapshot exactly one week earlier (negative = faster); null if none. */
  changeVsLastWeekS: number | null;
  /** Latest minus the snapshot exactly four weeks earlier; null if none. */
  changeVs4WeeksS: number | null;
}

/** One series per distance, shortest distance first, points oldest first. */
export function buildHistory(rows: SnapshotRow[]): HistorySeries[] {
  const byLabel = new Map<string, SnapshotRow[]>();
  for (const r of rows) {
    const list = byLabel.get(r.label) ?? [];
    list.push(r);
    byLabel.set(r.label, list);
  }
  const series: HistorySeries[] = [];
  for (const [label, list] of byLabel) {
    list.sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
    const points = list.map((r) => ({
      date: r.snapshotDate,
      predictedS: r.predictedS,
      lowS: r.lowS,
      highS: r.highS,
      reconstructed: r.reconstructed,
    }));
    const latest = points[points.length - 1]!;
    const at = (daysBack: number) =>
      points.find(
        (p) => toMs(p.date) === toMs(latest.date) - daysBack * DAY_MS,
      );
    const diff = (p: HistoryPoint | undefined) =>
      p ? latest.predictedS - p.predictedS : null;
    const newest = list[list.length - 1]!;
    series.push({
      label,
      distanceM: newest.distanceM,
      extrapolated: newest.extrapolated,
      points,
      latest,
      changeVsLastWeekS: diff(at(7)),
      changeVs4WeeksS: diff(at(28)),
    });
  }
  return series.sort((a, b) => a.distanceM - b.distanceM);
}

/** `-2:05`, `+0:40`, `0:00`; seconds as a signed m:ss or h:mm:ss. */
export function fmtSignedDuration(totalS: number): string {
  const sign = totalS < 0 ? '-' : totalS > 0 ? '+' : '';
  const s = Math.abs(Math.round(totalS));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0
    ? `${sign}${h}:${String(m).padStart(2, '0')}:${sec}`
    : `${sign}${m}:${sec}`;
}

/** GET /api/race-predictions/history response. */
export interface RacePredictionHistoryResponse {
  series: HistorySeries[];
}

/** Seconds as `H:MM:SS` or `M:SS`. */
export function fmtDuration(totalS: number): string {
  const s = Math.round(totalS);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
