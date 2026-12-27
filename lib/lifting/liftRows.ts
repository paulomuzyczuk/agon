import type { SyncRow } from '../outboxQueue';
import type { ExerciseState, SetState, WorkoutState } from './workoutState';

// Workout state -> replicated rows (MZY-524). The workout screen writes through
// the same outbox as every other PWA form (lib/sync/client.ts submitRows), so a
// session logged in airplane mode syncs when there is signal. Each builder
// returns whole-field rows (optional fields as null, deleted_at: null) like
// lib/sync/entryRows.ts; ids come from the workout state. Pure.

const iso = (ms: number | null): string | null =>
  ms == null ? null : new Date(ms).toISOString();

export interface SessionInfo {
  /** Athlete-local calendar date, YYYY-MM-DD. */
  date: string;
  routineId: string;
  /** Routine code ('A' | 'B' | 'C' | 'physio'); the existing session_type column. */
  sessionType: string;
  plannedSessionId?: string | null;
}

export function exerciseRow(
  sessionId: string,
  e: ExerciseState,
  order: number,
): SyncRow {
  return {
    table: 'lifting_exercises',
    id: e.id,
    values: {
      session_id: sessionId,
      exercise: e.exercise,
      exercise_order: order,
      routine_exercise_id: e.routineExerciseId,
      skipped: e.skipped,
      swapped_from: e.swappedFrom,
      notes: null,
      deleted_at: null,
    },
  };
}

/** The session and every planned exercise, written when the workout starts. */
export function startRows(state: WorkoutState, info: SessionInfo): SyncRow[] {
  return [
    {
      table: 'lifting_sessions',
      id: state.sessionId,
      values: {
        date: info.date,
        session_type: info.sessionType,
        source: 'app',
        routine_id: info.routineId,
        planned_session_id: info.plannedSessionId ?? null,
        started_at: iso(state.startedAt),
        ended_at: null,
        knee_check: null,
        notes: null,
        deleted_at: null,
      },
    },
    ...state.exercises.map((e, i) => exerciseRow(state.sessionId, e, i)),
  ];
}

/** A logged set with everything the workout knew about it (targets, hint, timing). */
export function setRow(exerciseId: string, s: SetState): SyncRow {
  return {
    table: 'lifting_sets',
    id: s.id,
    values: {
      exercise_id: exerciseId,
      set_number: s.setNumber,
      reps: s.reps,
      weight_kg: s.weightKg,
      rpe: s.rpe,
      rest_s: s.restS,
      is_warmup: false,
      is_failure: false,
      notes: null,
      started_at: iso(s.startedAt),
      completed_at: iso(s.completedAt),
      duration_s: s.durationS,
      duration_other_side_s: s.durationOtherSideS,
      target_reps: s.targetReps,
      target_weight_kg: s.targetWeightKg,
      hint_weight_kg: s.hintWeightKg,
      hint_reps: s.hintReps,
      deleted_at: null,
    },
  };
}

/** The measured rest, written onto the previous set once the next one starts. */
export function restRow(s: SetState): SyncRow {
  return { table: 'lifting_sets', id: s.id, values: { rest_s: s.restS } };
}

/** Swap / skip changes after the exercise row exists. */
export function exerciseUpdateRow(e: ExerciseState): SyncRow {
  return {
    table: 'lifting_exercises',
    id: e.id,
    values: {
      exercise: e.exercise,
      skipped: e.skipped,
      swapped_from: e.swappedFrom,
    },
  };
}

export interface FinishInfo {
  kneeCheck: 'fine' | 'sore' | 'pain' | null;
  /** 1..10, usually the average logged RPE rounded; null if none logged. */
  perceivedEffort: number | null;
  notes?: string | null;
}

export function finishRows(state: WorkoutState, info: FinishInfo): SyncRow[] {
  const end = state.endedAt ?? state.startedAt;
  return [
    {
      table: 'lifting_sessions',
      id: state.sessionId,
      values: {
        ended_at: iso(end),
        duration_min: Math.max(1, Math.round((end - state.startedAt) / 60_000)),
        knee_check: info.kneeCheck,
        perceived_effort: info.perceivedEffort,
        notes: info.notes ?? null,
      },
    },
  ];
}

/**
 * Rows to queue after a state transition: a set that was just completed (whole
 * row), a set whose measured rest was just written, a swapped/skipped
 * exercise. Comparing states keeps the writes independent of which action ran.
 */
export function changedRows(prev: WorkoutState, next: WorkoutState): SyncRow[] {
  const rows: SyncRow[] = [];
  next.exercises.forEach((e, i) => {
    const before = prev.exercises[i];
    if (!before) return;
    if (before.exercise !== e.exercise || before.skipped !== e.skipped)
      rows.push(exerciseUpdateRow(e));
    e.sets.forEach((s, j) => {
      const was = before.sets[j];
      if (s.completedAt != null && was?.completedAt !== s.completedAt)
        rows.push(setRow(e.id, s));
      else if (was && s.restS !== was.restS) rows.push(restRow(s));
    });
  });
  return rows;
}

/** Throwing a started workout away: the session becomes a tombstone (its children drop out of every reader). */
export function discardRows(state: WorkoutState, nowMs: number): SyncRow[] {
  return [
    {
      table: 'lifting_sessions',
      id: state.sessionId,
      values: { deleted_at: new Date(nowMs).toISOString() },
    },
  ];
}
