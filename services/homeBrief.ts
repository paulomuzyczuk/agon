import { query } from './db';
import type { HomeBrief, SleepNight } from '../lib/homeBrief';
import { getReadiness } from './homeReadiness';
import { getLastActivity, getWeekDistance } from './homeWeek';
import { getHintNote, getKneeNote } from './homeLift';
import { nextGoalRace } from './goalRaces';
import { logger } from './logger';
import { buildHomeRace } from '../lib/homeRace';

// Read side of the home page (MZY-615): what the plan says for the athlete's
// local day, whether last night's sleep arrived and when weight was last logged.
// The device sends its own date, so "today" never depends on the server's zone.

function daysBefore(dateISO: string, n: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

interface NightRow {
  date: string;
  minutes: string;
  start_at: string | null;
  end_at: string | null;
  deep: string | null;
  light: string | null;
  rem: string | null;
  manual: boolean;
}

/** The newest night as the brief reports it; stages only when the source has all three. */
function toSleepNight(night: NightRow, napMinutes: number): SleepNight {
  const staged = night.deep != null && night.light != null && night.rem != null;
  return {
    date: night.date,
    minutes: Number(night.minutes),
    startAt: night.start_at ? new Date(night.start_at).toISOString() : null,
    endAt: night.end_at ? new Date(night.end_at).toISOString() : null,
    stages: staged
      ? {
          deep: Number(night.deep),
          light: Number(night.light),
          rem: Number(night.rem),
        }
      : null,
    manual: night.manual,
    napMinutes,
  };
}

export async function getHomeBrief(date: string): Promise<HomeBrief> {
  const since = daysBefore(date, 1);
  const [
    planned,
    weight,
    sleep,
    naps,
    readiness,
    week,
    lastActivity,
    knee,
    nextRace,
  ] = await Promise.all([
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
    // The effective-sessions view rather than the dbt mart: the card must not
    // depend on a dbt run, and the view holds the manual-vs-ingested rule (MZY-652).
    query<{
      date: string;
      minutes: string;
      start_at: string | null;
      end_at: string | null;
      deep: string | null;
      light: string | null;
      rem: string | null;
      manual: boolean;
    }>(
      `SELECT to_char(date, 'YYYY-MM-DD') AS date, sum(minutes_asleep) AS minutes,
              min(start_at) AS start_at, max(end_at) AS end_at,
              sum(deep_min) AS deep, sum(light_min) AS light, sum(rem_min) AS rem,
              bool_and(source = 'manual') AS manual
         FROM public.sleep_sessions_effective
        WHERE date BETWEEN $1::date AND $2::date AND minutes_asleep > 0
          AND is_main_sleep IS DISTINCT FROM false
        GROUP BY date ORDER BY date DESC LIMIT 1`,
      [since, date],
    ),
    // Naps are kept apart from the night (MZY-653): "last night" must not include them.
    query<{ minutes: string | null }>(
      `SELECT sum(minutes_asleep) AS minutes FROM public.sleep_sessions_effective
        WHERE date = $1::date AND is_main_sleep = false AND minutes_asleep > 0`,
      [date],
    ),
    getReadiness(date),
    getWeekDistance(date),
    getLastActivity(date),
    getKneeNote(date),
    // A failed race read must not blank the whole Home: no countdown, everything else stays.
    nextGoalRace(date, ['A']).catch((err) => {
      logger.warn('home: next race unavailable', {
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }),
  ]);
  const plannedToday = planned.rows.map((r) => ({
    kind: r.session_kind,
    description: r.description,
    startTime: r.start,
    status: r.status,
  }));
  const hint = await getHintNote(date, plannedToday);
  const night = sleep.rows[0];
  return {
    date,
    planned: plannedToday,
    sleep: night
      ? toSleepNight(night, Number(naps.rows[0]?.minutes ?? 0))
      : null,
    lastWeightDate: weight.rows[0]?.last ?? null,
    readiness,
    week,
    lastActivity,
    hint,
    knee,
    race: nextRace ? buildHomeRace(date, nextRace) : null,
  };
}
