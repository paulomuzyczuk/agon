import { query } from './db';
import type { LastActivity, WeekDistance } from '../lib/homeBrief';
import { weekBounds } from '../lib/homeBrief';

// This week's running distance against the plan, and the last thing the athlete
// did (MZY-615). Plain queries over the operational tables.

export async function getWeekDistance(
  today: string,
): Promise<WeekDistance | null> {
  const { monday, sunday } = weekBounds(today);
  const [planned, done] = await Promise.all([
    query<{
      date: string;
      description: string | null;
      km: string | null;
      status: string;
    }>(
      `SELECT to_char(date, 'YYYY-MM-DD') AS date, description, target_distance_km AS km, status
         FROM public.planned_sessions
        WHERE session_kind = 'run' AND status <> 'skipped'
          AND date BETWEEN $1::date AND $2::date
        ORDER BY date, start_time NULLS LAST`,
      [monday, sunday],
    ),
    query<{ km: string | null }>(
      `SELECT sum(distance_km) AS km FROM public.runs WHERE date BETWEEN $1::date AND $2::date`,
      [monday, sunday],
    ),
  ]);
  const plannedKm = planned.rows.reduce((s, r) => s + Number(r.km ?? 0), 0);
  const doneKm = Number(done.rows[0]?.km ?? 0);
  if (plannedKm === 0 && doneKm === 0) return null;
  const next = planned.rows.find(
    (r) => r.date >= today && r.status !== 'completed',
  );
  return {
    plannedKm: Math.round(plannedKm * 10) / 10,
    doneKm: Math.round(doneKm * 10) / 10,
    next: next
      ? {
          date: next.date,
          title: next.description?.split(' — ')[0]?.trim() || 'Run',
          km: next.km == null ? null : Number(next.km),
        }
      : null,
  };
}

export async function getLastActivity(
  today: string,
): Promise<LastActivity | null> {
  const { rows } = await query<{
    kind: 'run' | 'ride' | 'lift';
    title: string | null;
    date: string;
    km: string | null;
    seconds: number | null;
  }>(
    `SELECT kind, title, to_char(date, 'YYYY-MM-DD') AS date, km, seconds FROM (
       (SELECT 'run' AS kind, 'Run' AS title, date, distance_km AS km, duration_s AS seconds, created_at
          FROM public.runs WHERE date <= $1::date ORDER BY date DESC, created_at DESC LIMIT 1)
       UNION ALL
       (SELECT 'ride', 'Ride', date, distance_km, duration_s, created_at
          FROM public.rides WHERE date <= $1::date ORDER BY date DESC, created_at DESC LIMIT 1)
       UNION ALL
       (SELECT 'lift', session_type, date, NULL, duration_min * 60, created_at
          FROM public.lifting_sessions WHERE deleted_at IS NULL AND date <= $1::date
         ORDER BY date DESC, created_at DESC LIMIT 1)
     ) u ORDER BY date DESC, created_at DESC LIMIT 1`,
    [today],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    kind: r.kind,
    title: r.title ?? 'Session',
    date: r.date,
    distanceKm: r.km == null ? null : Math.round(Number(r.km) * 10) / 10,
    durationMin: r.seconds == null ? null : Math.round(Number(r.seconds) / 60),
  };
}
