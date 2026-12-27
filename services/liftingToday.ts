import { query } from './db';

// The planned lift(s) of one day for the Today screen (MZY-524): what the
// training plan (planned_sessions, Google Calendar) says, so Today can show its
// title and start time next to the routine whose weekday matches. The routines
// themselves come from the device replica, so the screen still works offline.

export interface PlannedLift {
  id: string;
  date: string;
  description: string | null;
  sessionType: string | null;
  /** HH:MM, or null when the plan pins no start time. */
  startTime: string | null;
  status: string;
}

export async function plannedLiftsOn(dateISO: string): Promise<PlannedLift[]> {
  const { rows } = await query<{
    id: string;
    date: string;
    description: string | null;
    target_session_type: string | null;
    start: string | null;
    status: string;
  }>(
    `SELECT id, to_char(date, 'YYYY-MM-DD') AS date, description, target_session_type,
            to_char(start_time, 'HH24:MI') AS start, status
       FROM public.planned_sessions
      WHERE date = $1::date AND session_kind = 'lift' AND status <> 'skipped'
      ORDER BY start_time NULLS LAST, created_at`,
    [dateISO],
  );
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    description: r.description,
    sessionType: r.target_session_type,
    startTime: r.start,
    status: r.status,
  }));
}
