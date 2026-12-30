import { query } from './db';
import {
  computeReadiness,
  type DayValue,
  type Readiness,
} from '../lib/readiness';

// The readiness v0 inputs for the home page (MZY-636, provisional: see
// lib/readiness.ts). Raw tables and the effective-sessions view, not the dbt
// marts, so the card does not depend on a dbt run.

const WINDOW_DAYS = 30; // 28-day baseline plus today's reading and slack

const toSeries = (rows: { d: string; v: string | number }[]): DayValue[] =>
  rows.map((r) => ({ date: r.d, value: Number(r.v) }));

export async function getReadiness(today: string): Promise<Readiness> {
  const range = [today, WINDOW_DAYS];
  const [sleep, hrv, rhr, tsb] = await Promise.all([
    query<{ d: string; v: string }>(
      `SELECT to_char(date, 'YYYY-MM-DD') AS d, sum(minutes_asleep) AS v
         FROM public.sleep_sessions_effective
        WHERE date BETWEEN $1::date - $2::int AND $1::date
          AND minutes_asleep > 0 AND is_main_sleep IS DISTINCT FROM false
        GROUP BY date`,
      range,
    ),
    query<{ d: string; v: string }>(
      `SELECT to_char(date, 'YYYY-MM-DD') AS d, avg(daily_rmssd) AS v
         FROM public.hrv_daily
        WHERE date BETWEEN $1::date - $2::int AND $1::date AND daily_rmssd > 0
        GROUP BY date`,
      range,
    ),
    query<{ d: string; v: string }>(
      `SELECT to_char(date, 'YYYY-MM-DD') AS d, avg(resting_hr) AS v
         FROM public.daily_activity
        WHERE date BETWEEN $1::date - $2::int AND $1::date AND resting_hr > 0
        GROUP BY date`,
      range,
    ),
    query<{ d: string; v: string }>(
      `SELECT to_char(date, 'YYYY-MM-DD') AS d, tsb AS v
         FROM public.training_load_daily
        WHERE date <= $1::date AND tsb IS NOT NULL
        ORDER BY date DESC LIMIT 1`,
      [today],
    ),
  ]);
  const form = toSeries(tsb.rows)[0] ?? null;
  return computeReadiness({
    today,
    sleepMinutes: toSeries(sleep.rows),
    hrv: toSeries(hrv.rows),
    restingHr: toSeries(rhr.rows),
    tsb: form,
  });
}
