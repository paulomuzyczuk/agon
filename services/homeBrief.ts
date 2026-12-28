import { query } from './db';
import type { HomeBrief } from '../lib/homeBrief';

// Read side of the home page (MZY-615): what the plan says for the athlete's
// local day, whether last night's sleep arrived and when weight was last logged.
// The device sends its own date, so "today" never depends on the server's zone.

function daysBefore(dateISO: string, n: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export async function getHomeBrief(date: string): Promise<HomeBrief> {
  const since = daysBefore(date, 1);
  const [planned, weight, sleep] = await Promise.all([
    query<{
      session_kind: string;
      description: string | null;
      start: string | null;
      status: string;
    }>(
      `SELECT session_kind, description, to_char(start_time, 'HH24:MI') AS start, status
         FROM public.planned_sessions
        WHERE date = $1::date AND status <> 'skipped'
        ORDER BY start_time NULLS LAST, created_at`,
      [date],
    ),
    query<{ last: string | null }>(
      `SELECT to_char(max(date), 'YYYY-MM-DD') AS last
         FROM public.body_metrics
        WHERE weight_kg IS NOT NULL AND date <= $1::date`,
      [date],
    ),
    // Raw sessions rather than the dbt mart: the card must not depend on a dbt
    // run (and the mart does not exist in a fresh or test database).
    query<{ date: string; minutes: string }>(
      `SELECT to_char(date, 'YYYY-MM-DD') AS date, sum(minutes_asleep) AS minutes
         FROM public.sleep_sessions
        WHERE date BETWEEN $1::date AND $2::date AND minutes_asleep > 0
        GROUP BY date ORDER BY date DESC LIMIT 1`,
      [since, date],
    ),
  ]);
  const night = sleep.rows[0];
  return {
    date,
    planned: planned.rows.map((r) => ({
      kind: r.session_kind,
      description: r.description,
      startTime: r.start,
      status: r.status,
    })),
    sleep: night ? { date: night.date, minutes: Number(night.minutes) } : null,
    lastWeightDate: weight.rows[0]?.last ?? null,
  };
}
