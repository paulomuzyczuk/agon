import { z } from 'zod';
import { query } from './db';
import { setSessionStartTime } from './plannedSessions';
import { RESOLVED_DATE } from './plannedSessionView';
import {
  isValidTimeZone,
  raceStartInstant,
  type RaceKind,
  type RacePriority,
  type RaceStatus,
} from '../lib/goalRace';

// Goal races (MZY-670), the reader and the one writer. The date and start time are
// the linked planned session's (resolved with its adjustment), read through the
// same join the calendar sync uses, so a session moved anywhere moves its race.

export interface GoalRace {
  id: string;
  slug: string;
  name: string;
  kind: RaceKind;
  priority: RacePriority;
  location: string | null;
  timeZone: string;
  distanceKm: number;
  goalTimeS: number | null;
  status: RaceStatus;
  plannedSessionId: string;
  /** The race's local date, as the session resolves it. */
  date: string;
  /** Local HH:MM, or null while the session has no start time (then no instant either). */
  startTime: string | null;
  /** Absolute start (ISO, UTC), or null without a start time. */
  startInstant: string | null;
}

interface RaceRow {
  id: string;
  slug: string;
  name: string;
  kind: RaceKind;
  priority: RacePriority;
  location: string | null;
  time_zone: string;
  distance_km: string;
  goal_time_s: number | null;
  status: RaceStatus;
  planned_session_id: string;
  date: string;
  start_time: string | null;
}

const RACE_SELECT = `
  g.id, g.slug, g.name, g.kind, g.priority, g.location, g.time_zone, g.distance_km,
  g.goal_time_s, g.status, g.planned_session_id,
  to_char(${RESOLVED_DATE}, 'YYYY-MM-DD') AS date,
  to_char(p.start_time, 'HH24:MI') AS start_time`;

const RACE_FROM = `
  FROM public.goal_races g
  JOIN public.planned_sessions p ON p.id = g.planned_session_id
  LEFT JOIN public.session_adjustments a
    ON a.planned_session_id = p.id AND a.deleted_at IS NULL`;

function toRace(r: RaceRow): GoalRace {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    kind: r.kind,
    priority: r.priority,
    location: r.location,
    timeZone: r.time_zone,
    distanceKm: Number(r.distance_km),
    goalTimeS: r.goal_time_s,
    status: r.status,
    plannedSessionId: r.planned_session_id,
    date: r.date,
    startTime: r.start_time,
    startInstant: r.start_time
      ? raceStartInstant({ date: r.date, startTime: r.start_time, timeZone: r.time_zone })
      : null,
  };
}

/** Every goal race, soonest first. */
export async function listGoalRaces(): Promise<GoalRace[]> {
  const { rows } = await query<RaceRow>(
    `SELECT ${RACE_SELECT} ${RACE_FROM} ORDER BY ${RESOLVED_DATE}, g.slug`,
  );
  return rows.map(toRace);
}

/**
 * The next race on or after `today` (the athlete's local date) that is still to run.
 * `priorities` narrows it: Home counts down to the next A-race only.
 */
export async function nextGoalRace(
  today: string,
  priorities: RacePriority[] = ['A', 'B', 'C'],
): Promise<GoalRace | null> {
  const { rows } = await query<RaceRow>(
    `SELECT ${RACE_SELECT} ${RACE_FROM}
      WHERE ${RESOLVED_DATE} >= $1::date AND g.status = 'upcoming' AND g.priority = ANY($2::text[])
      ORDER BY ${RESOLVED_DATE} LIMIT 1`,
    [today, priorities],
  );
  return rows[0] ? toRace(rows[0]) : null;
}

const RACE_KINDS = ['marathon', 'ultra', 'half_marathon', 'road', 'other'] as const;

export const goalRaceSpecSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,59}$/, 'slug: lowercase letters, digits and dashes'),
  name: z.string().min(1).max(120),
  kind: z.enum(RACE_KINDS),
  priority: z.enum(['A', 'B', 'C']),
  location: z.string().max(120).nullable().default(null),
  timeZone: z.string().superRefine((tz, ctx) => {
    if (!isValidTimeZone(tz)) {
      ctx.addIssue({ code: 'custom', message: `timeZone: expected an IANA zone such as Europe/Madrid, received '${tz}'` });
    }
  }),
  distanceKm: z.number().positive().max(1000),
  goalTimeS: z.number().int().positive().nullable().default(null),
  /** Local date of the race: names its planned run session (plan_key "<date>:run"). */
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Local HH:MM. Pinned onto the session as a strong start time. */
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export type GoalRaceSpec = z.input<typeof goalRaceSpecSchema>;

/**
 * Create or update a race, idempotent on `slug`, and link it to its planned session.
 * The session must already exist (the plan file seeds it): a race never invents a
 * date. The start time goes onto the session, the one place it lives, as a 'strong'
 * pin so the calendar sync keeps it. Status is never touched here, so a re-run after
 * the race does not reopen it.
 */
export async function upsertGoalRace(input: GoalRaceSpec): Promise<GoalRace> {
  const spec = goalRaceSpecSchema.parse(input);
  const planKey = `${spec.sessionDate}:run`;
  const { rows: sessions } = await query<{ id: string; start_time: string | null }>(
    `SELECT id, to_char(start_time, 'HH24:MI') AS start_time
       FROM public.planned_sessions WHERE plan_key = $1`,
    [planKey],
  );
  const session = sessions[0];
  if (!session) {
    throw new Error(
      `upsertGoalRace('${spec.slug}'): no planned session with plan_key '${planKey}'; seed the plan file first`,
    );
  }
  if (session.start_time !== spec.startTime) {
    await setSessionStartTime(session.id, spec.startTime, `goal race ${spec.slug}`);
  }
  await query(
    `INSERT INTO public.goal_races
       (slug, name, kind, priority, location, time_zone, distance_km, goal_time_s, planned_session_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (slug) DO UPDATE SET
       name = EXCLUDED.name, kind = EXCLUDED.kind, priority = EXCLUDED.priority,
       location = EXCLUDED.location, time_zone = EXCLUDED.time_zone,
       distance_km = EXCLUDED.distance_km, goal_time_s = EXCLUDED.goal_time_s,
       planned_session_id = EXCLUDED.planned_session_id`,
    [
      spec.slug,
      spec.name,
      spec.kind,
      spec.priority,
      spec.location,
      spec.timeZone,
      spec.distanceKm,
      spec.goalTimeS,
      session.id,
    ],
  );
  const { rows } = await query<RaceRow>(
    `SELECT ${RACE_SELECT} ${RACE_FROM} WHERE g.slug = $1`,
    [spec.slug],
  );
  return toRace(rows[0] as RaceRow);
}
