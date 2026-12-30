import { query } from './db';
import {
  buildHintNote,
  buildKneeNote,
  groupHistory,
  routineCodeFromPlan,
  type HistoryRow,
  type HomeHintNote,
  type KneeCheck,
  type KneeNote,
  type PhysioSchedule,
} from '../lib/homeLift';
import type { PlannedToday } from '../lib/homeBrief';

// Read side of the two lift notes on the home page (MZY-615). The routines and
// the logged sets are the server copy of the device replica (every reader
// filters deleted_at), so no new table: the hint is the double progression of
// lib/lifting/progression.ts over the last two sessions of each exercise.

const HISTORY_DAYS = 120;
const KNEE_RECENT_DAYS = 30;

function isoWeekday(dateISO: string): number {
  return ((new Date(`${dateISO}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

function daysBefore(dateISO: string, n: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

async function routineFor(code: string | null, date: string) {
  const { rows } = await query<{ id: string; code: string }>(
    code
      ? `SELECT id, code FROM public.lift_routines
          WHERE kind = 'lift' AND active AND deleted_at IS NULL AND code = $1`
      : `SELECT id, code FROM public.lift_routines
          WHERE kind = 'lift' AND active AND deleted_at IS NULL AND $1::smallint = ANY(weekdays)
          ORDER BY code LIMIT 1`,
    [code ?? isoWeekday(date)],
  );
  return rows[0] ?? null;
}

/** The progress hint for the lift planned today that is not done yet; null when none or no history. */
export async function getHintNote(date: string, planned: PlannedToday[]): Promise<HomeHintNote | null> {
  const lift = planned.find((s) => s.kind === 'lift' && s.status !== 'completed');
  if (!lift) return null;
  const routine = await routineFor(routineCodeFromPlan(lift.description), date);
  if (!routine) return null;
  const { rows: prescribed } = await query<{
    exercise: string;
    rep_min: number;
    rep_max: number;
    increment_kg: string | null;
  }>(
    `SELECT exercise, rep_min, rep_max, increment_kg
       FROM public.lift_routine_exercises
      WHERE routine_id = $1 AND deleted_at IS NULL AND mode = 'reps'
        AND rep_min IS NOT NULL AND rep_max IS NOT NULL
      ORDER BY position`,
    [routine.id],
  );
  if (prescribed.length === 0) return null;
  const { rows } = await query<{
    exercise: string;
    session_id: string;
    date: string;
    created_at: string;
    set_number: number;
    weight_kg: string;
    reps: number;
    rpe: string | null;
  }>(
    `SELECT le.exercise, s.id AS session_id, to_char(s.date, 'YYYY-MM-DD') AS date,
            s.created_at, st.set_number, st.weight_kg, st.reps, st.rpe
       FROM public.lifting_sets st
       JOIN public.lifting_exercises le ON le.id = st.exercise_id
       JOIN public.lifting_sessions s ON s.id = le.session_id
      WHERE st.deleted_at IS NULL AND le.deleted_at IS NULL AND s.deleted_at IS NULL
        AND le.skipped = false AND st.is_warmup = false
        AND st.weight_kg IS NOT NULL AND st.reps IS NOT NULL
        AND le.exercise = ANY($1::text[])
        AND s.date < $2::date AND s.date >= $3::date`,
    [prescribed.map((p) => p.exercise), date, daysBefore(date, HISTORY_DAYS)],
  );
  const history = groupHistory(
    rows.map(
      (r): HistoryRow => ({
        exercise: r.exercise,
        sessionId: r.session_id,
        date: r.date,
        createdAt: new Date(r.created_at).toISOString(),
        setNumber: r.set_number,
        weightKg: Number(r.weight_kg),
        reps: r.reps,
        rpe: r.rpe == null ? null : Number(r.rpe),
      }),
    ),
  );
  return buildHintNote(
    routine.code,
    prescribed.map((p) => ({
      exercise: p.exercise,
      repMin: p.rep_min,
      repMax: p.rep_max,
      incrementKg: p.increment_kg == null ? null : Number(p.increment_kg),
      history: history.get(p.exercise) ?? [],
    })),
  );
}

/** The knee note: the last 3 knee checks (30 days at most), an active knee injury and the physio routine. */
export async function getKneeNote(date: string): Promise<KneeNote | null> {
  const [checks, injury, physio, done] = await Promise.all([
    query<{ knee_check: KneeCheck }>(
      `SELECT knee_check FROM public.lifting_sessions
        WHERE deleted_at IS NULL AND knee_check IS NOT NULL
          AND date <= $1::date AND date >= $2::date
        ORDER BY date DESC, created_at DESC LIMIT 3`,
      [date, daysBefore(date, KNEE_RECENT_DAYS)],
    ),
    query<{ found: boolean }>(
      `SELECT true AS found FROM public.injuries
        WHERE deleted_at IS NULL AND status IN ('active', 'improving')
          AND body_part ILIKE '%knee%' LIMIT 1`,
    ),
    query<{ weekdays: number[]; ends_on: string | null }>(
      `SELECT weekdays, to_char(ends_on, 'YYYY-MM-DD') AS ends_on FROM public.lift_routines
        WHERE kind = 'physio' AND active AND deleted_at IS NULL LIMIT 1`,
    ),
    query<{ found: boolean }>(
      `SELECT true AS found FROM public.lifting_sessions
        WHERE deleted_at IS NULL AND session_type = 'physio' AND date = $1::date LIMIT 1`,
      [date],
    ),
  ]);
  const schedule: PhysioSchedule | null = physio.rows[0]
    ? { weekdays: physio.rows[0].weekdays, endsOn: physio.rows[0].ends_on }
    : null;
  return buildKneeNote({
    checks: checks.rows.map((r) => r.knee_check),
    activeInjury: injury.rows.length > 0,
    physio: schedule,
    physioDoneToday: done.rows.length > 0,
    today: date,
  });
}
