import { nextHint, type Hint, type WorkingSet } from './lifting/progression';

// The two lift notes of the home page (MZY-615): a progress hint for the lift
// planned today and the knee note. Pure, so every sentence is testable. The
// hint is the double progression of lib/lifting/progression.ts, nothing new;
// the knee note only repeats what the athlete logged (knee_check), it never
// reads a diagnosis into it.

export interface LiftHintExercise {
  exercise: string;
  repMin: number;
  repMax: number;
  incrementKg: number | null;
  /** Working sets of the last sessions, most recent session first. */
  history: WorkingSet[][];
}

export interface HomeHintNote {
  /** The routine code ('C'), for the chip. */
  routine: string;
  title: string;
  text: string;
}

// A weight increase is the news; a plain extra rep next; holding the weight last.
const REASON_RANK: Record<Hint['reason'], number> = {
  reached_top: 0,
  below_min_twice: 1,
  add_rep: 2,
  hold_hard: 3,
};

const fmtKg = (kg: number): string =>
  Number.isInteger(kg) ? String(kg) : kg.toFixed(1);

/** Sets done at the session's working weight, in the order they were logged. */
function lastWorkingSets(
  history: WorkingSet[][],
): { weightKg: number; reps: number[] } | null {
  const last = history.find((s) => s.length > 0);
  if (!last) return null;
  const weightKg = Math.max(...last.map((s) => s.weightKg));
  return {
    weightKg,
    reps: last.filter((s) => s.weightKg === weightKg).map((s) => s.reps),
  };
}

function hintSentence(h: Hint, repMax: number): string {
  switch (h.reason) {
    case 'reached_top':
      return `Every set reached ${repMax}. Add weight and start the range again.`;
    case 'below_min_twice':
      return 'Under the rep range twice in a row. Back off the weight.';
    case 'hold_hard':
      return 'At the top of the range but hard. Hold the weight.';
    case 'add_rep':
      return `Aim for ${h.reps} on every set.`;
  }
}

/** The one exercise of tonight's routine worth a note, or null with no history to go on. */
export function buildHintNote(
  routine: string,
  exercises: LiftHintExercise[],
): HomeHintNote | null {
  const scored = exercises
    .map((e, position) => ({
      e,
      position,
      hint: nextHint({
        history: e.history,
        repMin: e.repMin,
        repMax: e.repMax,
        incrementKg: e.incrementKg,
      }),
    }))
    .filter((x): x is typeof x & { hint: Hint } => x.hint !== null)
    .sort(
      (a, b) =>
        REASON_RANK[a.hint.reason] - REASON_RANK[b.hint.reason] ||
        a.position - b.position,
    );
  const top = scored[0];
  if (!top) return null;
  const last = lastWorkingSets(top.e.history)!;
  return {
    routine,
    title: `Progress hint: ${top.e.exercise.toLowerCase()} ${fmtKg(top.hint.weightKg)} kg × ${top.hint.reps}`,
    text: `Last time ${last.reps.join(', ')} at ${fmtKg(last.weightKg)} kg. ${hintSentence(top.hint, top.e.repMax)}`,
  };
}

/** The routine code in "Lift C — pull": the plan names it, the weekday is the fallback. */
export function routineCodeFromPlan(description: string | null): string | null {
  return /^Lift ([A-Z])\b/.exec(description ?? '')?.[1] ?? null;
}

/** Sets in logged order grouped into sessions, newest two sessions per exercise. */
export interface HistoryRow {
  exercise: string;
  sessionId: string;
  date: string;
  createdAt: string;
  setNumber: number;
  weightKg: number;
  reps: number;
  rpe: number | null;
}

export function groupHistory(
  rows: HistoryRow[],
  maxSessions = 2,
): Map<string, WorkingSet[][]> {
  const bySession = new Map<string, HistoryRow[]>();
  for (const r of rows) {
    const key = `${r.exercise}\u0000${r.sessionId}`;
    bySession.set(key, [...(bySession.get(key) ?? []), r]);
  }
  const perExercise = new Map<string, HistoryRow[][]>();
  for (const sets of bySession.values())
    perExercise.set(sets[0]!.exercise, [
      ...(perExercise.get(sets[0]!.exercise) ?? []),
      sets,
    ]);
  const out = new Map<string, WorkingSet[][]>();
  for (const [exercise, sessions] of perExercise) {
    sessions.sort(
      (a, b) =>
        b[0]!.date.localeCompare(a[0]!.date) ||
        b[0]!.createdAt.localeCompare(a[0]!.createdAt),
    );
    out.set(
      exercise,
      sessions
        .slice(0, maxSessions)
        .map((sets) =>
          [...sets]
            .sort((a, b) => a.setNumber - b.setNumber)
            .map(({ weightKg, reps, rpe }) => ({ weightKg, reps, rpe })),
        ),
    );
  }
  return out;
}

// ── Knee ────────────────────────────────────────────────────────────────────

export type KneeCheck = 'fine' | 'sore' | 'pain';

export interface PhysioSchedule {
  /** ISO weekdays, 1 = Monday .. 7 = Sunday. */
  weekdays: number[];
  /** Last day the routine runs (the marathon), or null. */
  endsOn: string | null;
}

export interface KneeInput {
  /** knee_check of the latest lifts, newest first (at most 3 are used). */
  checks: KneeCheck[];
  /** An injury of the knee that is active or improving. */
  activeInjury: boolean;
  physio: PhysioSchedule | null;
  physioDoneToday: boolean;
  today: string;
}

export interface KneeNote {
  title: string;
  text: string;
  /** True when the latest check was not "fine" or there is no check yet: the orange dot. */
  attention: boolean;
  /** The "Log physio" chip: only while a physio routine is running and today's is not logged. */
  physioChip: boolean;
}

const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

function isoWeekday(dateISO: string): number {
  return ((new Date(`${dateISO}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

function addDays(dateISO: string, n: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The weekday name of the next physio day after today, or null. */
function nextPhysioDay(p: PhysioSchedule, today: string): string | null {
  for (let i = 1; i <= 7; i++) {
    const date = addDays(today, i);
    if (p.endsOn && date > p.endsOn) return null;
    if (p.weekdays.includes(isoWeekday(date)))
      return WEEKDAYS[isoWeekday(date) - 1]!;
  }
  return null;
}

function physioLine(i: KneeInput, running: PhysioSchedule | null): string {
  if (!running) return 'No home physio is scheduled.';
  if (i.physioDoneToday) return 'Home physio done today.';
  if (running.weekdays.includes(isoWeekday(i.today)))
    return 'Home physio is on today.';
  const next = nextPhysioDay(running, i.today);
  return next
    ? `Home physio is on for ${next}.`
    : 'No home physio is scheduled.';
}

function kneeTitle(checks: KneeCheck[]): string {
  const last = checks[0];
  if (!last) return 'Knee: no check logged yet';
  if (last !== 'fine') return `Knee: ${last} at the last lift`;
  const rest = checks.slice(1);
  if (rest.every((c) => c === 'fine'))
    return checks.length === 1
      ? 'Knee: fine at the last lift'
      : `Knee: fine on the last ${checks.length} lifts`;
  return `Knee: fine at the last lift, ${rest.find((c) => c !== 'fine')} before`;
}

/**
 * The knee note, or null when there is neither an active knee injury nor a
 * check to report (the caller passes only recent checks).
 */
export function buildKneeNote(input: KneeInput): KneeNote | null {
  const checks = input.checks.slice(0, 3);
  if (checks.length === 0 && !input.activeInjury) return null;
  const running =
    input.physio &&
    (input.physio.endsOn == null || input.today <= input.physio.endsOn)
      ? input.physio
      : null;
  return {
    title: kneeTitle(checks),
    text: physioLine(input, running),
    attention: checks[0] !== 'fine',
    physioChip: running !== null && !input.physioDoneToday,
  };
}
