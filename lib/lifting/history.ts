import { bestE1RM } from '../liftProgression';
import {
  live,
  type ReplicaRow,
  type ReplicaTables,
} from '../sync/replicaState';
import type { WorkingSet } from './progression';

// Read models over the device replica for the workout screens (MZY-524): what
// the athlete did last time (feeds the progression hint and the "last: ..."
// line), the best e1RM so far, and the week strip on Today. Pure; every table
// is read through live() so tombstoned rows never show.

const num = (v: unknown): number | null => (v == null ? null : Number(v));

interface PastSet extends WorkingSet {
  date: string;
  createdAt: string;
  session: string;
}

function pastSets(
  tables: ReplicaTables,
  exercise: string,
  beforeDate: string,
): PastSet[] {
  const sessions = new Map(
    live(tables, 'lifting_sessions').map((r) => [r.id, r]),
  );
  const exercises = live(tables, 'lifting_exercises').filter(
    (e) => e.exercise === exercise && !e.skipped,
  );
  const byExercise = new Map(exercises.map((e) => [e.id, e]));
  const out: PastSet[] = [];
  for (const s of live(tables, 'lifting_sets')) {
    const ex = byExercise.get(String(s.exercise_id));
    const session = ex && sessions.get(String(ex.session_id));
    const weightKg = num(s.weight_kg);
    const reps = num(s.reps);
    if (!ex || !session || s.is_warmup === true) continue;
    if (weightKg == null || reps == null) continue;
    const date = String(session.date);
    if (date >= beforeDate) continue;
    out.push({
      weightKg,
      reps,
      rpe: num(s.rpe),
      date,
      createdAt: String(session.created_at ?? ''),
      session: session.id,
    });
  }
  return out;
}

/** Working sets of the most recent sessions for an exercise, most recent session first. */
export function exerciseHistory(
  tables: ReplicaTables,
  exercise: string,
  beforeDate: string,
  maxSessions = 2,
): WorkingSet[][] {
  const bySession = new Map<string, PastSet[]>();
  for (const s of pastSets(tables, exercise, beforeDate))
    bySession.set(s.session, [...(bySession.get(s.session) ?? []), s]);
  return [...bySession.values()]
    .sort(
      (a, b) =>
        b[0]!.date.localeCompare(a[0]!.date) ||
        b[0]!.createdAt.localeCompare(a[0]!.createdAt),
    )
    .slice(0, maxSessions)
    .map((sets) =>
      sets.map(({ weightKg, reps, rpe }) => ({ weightKg, reps, rpe })),
    );
}

/** "80 kg · 8, 8, 8, 8" for the hint card, or null with no history. */
export function lastSummary(history: WorkingSet[][]): string | null {
  const last = history[0];
  if (!last || last.length === 0) return null;
  const weight = Math.max(...last.map((s) => s.weightKg));
  const reps = last.filter((s) => s.weightKg === weight).map((s) => s.reps);
  return `${weight} kg · ${reps.join(', ')}`;
}

/** Best Epley e1RM over everything logged for the exercise before a date (null = none). */
export function bestE1RMBefore(
  tables: ReplicaTables,
  exercise: string,
  beforeDate: string,
): number | null {
  return bestE1RM(pastSets(tables, exercise, beforeDate));
}

export type DayState = 'done' | 'today' | 'upcoming' | 'missed' | 'none';

export interface WeekDay {
  date: string;
  /** 'M' | 'T' | ... */
  initial: string;
  /** Routine code planned that weekday ('A', 'B', 'C') or null. */
  code: string | null;
  state: DayState;
}

const INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday of a YYYY-MM-DD date: 1 = Monday .. 7 = Sunday. */
export function isoWeekday(iso: string): number {
  return ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

/** Monday..Sunday of the week containing `todayISO`, lift routines only. */
export function weekStrip(tables: ReplicaTables, todayISO: string): WeekDay[] {
  const monday = addDays(todayISO, -(isoWeekday(todayISO) - 1));
  const lifts = live(tables, 'lift_routines').filter(
    (r) => r.kind === 'lift' && r.active !== false,
  );
  // An app workout still being done (no end yet) is not a finished day.
  const logged = new Set(
    live(tables, 'lifting_sessions')
      .filter((s) => s.source !== 'app' || s.ended_at != null)
      .map((s) => String(s.date)),
  );
  return INITIALS.map((initial, i) => {
    const date = addDays(monday, i);
    const code = routineForWeekday(lifts, i + 1)?.code;
    let state: DayState = 'none';
    if (logged.has(date)) state = 'done';
    else if (date === todayISO) state = code ? 'today' : 'none';
    else if (code) state = date < todayISO ? 'missed' : 'upcoming';
    return { date, initial, code: code == null ? null : String(code), state };
  });
}

/** The active lift routine scheduled on an ISO weekday, if any. */
export function routineForWeekday(
  routines: ReplicaRow[],
  weekday: number,
): ReplicaRow | undefined {
  return routines.find(
    (r) =>
      r.kind === 'lift' &&
      r.active !== false &&
      Array.isArray(r.weekdays) &&
      (r.weekdays as number[]).includes(weekday),
  );
}

/**
 * The home physio routine if it is due today: active, scheduled on this ISO
 * weekday (Mon/Wed/Fri) and not past its end date (the marathon).
 */
export function physioDueToday(
  routines: ReplicaRow[],
  todayISO: string,
): ReplicaRow | undefined {
  const weekday = isoWeekday(todayISO);
  return routines.find(
    (r) =>
      r.kind === 'physio' &&
      r.active !== false &&
      Array.isArray(r.weekdays) &&
      (r.weekdays as number[]).includes(weekday) &&
      (r.ends_on == null || todayISO <= String(r.ends_on)),
  );
}

/** Active routines whose end date has passed: they switch themselves off. */
export function expiredRoutineIds(
  routines: ReplicaRow[],
  todayISO: string,
): string[] {
  return routines
    .filter(
      (r) =>
        r.active !== false && r.ends_on != null && todayISO > String(r.ends_on),
    )
    .map((r) => r.id);
}
