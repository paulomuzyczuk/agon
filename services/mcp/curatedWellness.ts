import { mdTable } from './curated';
import { readQuery } from './readonlyDb';

// Wellness reads for the MCP layer and Ask Agon (split out of curated.ts to keep it
// under the file-size cap).

/** One row per day, keyed by the column names of the dbt mart fct_wellness_daily
 *  (labels and units live in its YAML, see lib/semanticCatalog.generated.ts) plus
 *  `steps`, which the mart deliberately leaves out. Read from the raw tables so a
 *  night logged a minute ago is already there; day-level sleep is the SUM of the
 *  day's sessions, the rule stg_sleep_daily documents (is_main_sleep is NULL for
 *  every Google Health row, MZY-638). */
export interface WellnessRow {
  date: string;
  resting_hr: number | null;
  steps: number | null;
  active_minutes: number | null;
  daily_rmssd: string | null;
  deep_rmssd: string | null;
  minutes_asleep: number | null;
  sleep_efficiency: number | null;
  deep_min: number | null;
  light_min: number | null;
  rem_min: number | null;
  wake_min: number | null;
}

export async function wellnessRows(
  fromISO?: string,
  limit = 30,
): Promise<WellnessRow[]> {
  return readQuery<WellnessRow>(
    `SELECT to_char(d.date,'YYYY-MM-DD') AS date,
            d.resting_hr, d.steps, d.active_minutes,
            h.daily_rmssd, h.deep_rmssd,
            s.minutes_asleep, s.sleep_efficiency,
            s.deep_min, s.light_min, s.rem_min, s.wake_min
       FROM public.daily_activity d
       LEFT JOIN public.hrv_daily h ON h.date = d.date
       LEFT JOIN (
             SELECT date,
                    SUM(minutes_asleep) AS minutes_asleep,
                    CASE WHEN SUM(time_in_bed) > 0
                         THEN ROUND(100.0 * SUM(minutes_asleep) / SUM(time_in_bed))
                    END AS sleep_efficiency,
                    SUM(deep_min) AS deep_min, SUM(light_min) AS light_min,
                    SUM(rem_min) AS rem_min, SUM(wake_min) AS wake_min
               FROM public.sleep_sessions_effective GROUP BY date
            ) s ON s.date = d.date
      WHERE d.date >= $1
      ORDER BY d.date DESC LIMIT $2`,
    [fromISO ?? '1900-01-01', Math.min(Math.max(limit, 1), 100)],
  );
}

export async function wellnessSummary(fromISO?: string): Promise<string> {
  const rows = await wellnessRows(fromISO);
  return mdTable(
    [
      'date',
      'resting HR',
      'steps',
      'HRV (rmssd)',
      'sleep (min)',
      'sleep eff %',
    ],
    rows.map((r) => [
      r.date,
      r.resting_hr,
      r.steps,
      r.daily_rmssd,
      r.minutes_asleep,
      r.sleep_efficiency,
    ]),
  );
}
