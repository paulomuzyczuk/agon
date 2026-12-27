import {
  live,
  type ReplicaRow,
  type ReplicaTables,
} from '../sync/replicaState';
import { exerciseHistory, lastSummary } from './history';
import { nextHint, type Hint } from './progression';
import type { PlannedExercise, SetPlan } from './workoutState';

// Turns a routine's prescription plus the athlete's history into the plan of
// one workout (MZY-524): which sets to do, the progress hint per exercise and
// what to show next to it. The hint is stored on each set when it is logged
// (hint_weight_kg / hint_reps) so adherence can be analysed later. Pure.

const num = (v: unknown): number | null => (v == null ? null : Number(v));

/** Prescription facts the screens need; index-aligned with the workout's exercises. */
export interface ExerciseMeta {
  routineExerciseId: string;
  restS: number;
  mode: 'reps' | 'time';
  seconds: number | null;
  repMin: number | null;
  repMax: number | null;
  perSide: boolean;
  supersetGroup: string | null;
  optional: boolean;
  incrementKg: number | null;
  notes: string | null;
  hint: Hint | null;
  /** "80 kg · 8, 8, 8, 8", null with no history. */
  last: string | null;
}

export interface WorkoutPlan {
  planned: PlannedExercise[];
  meta: ExerciseMeta[];
}

/** The routine's exercises in order (tombstones dropped). */
export function routineExercises(
  tables: ReplicaTables,
  routineId: string,
): ReplicaRow[] {
  return live(tables, 'lift_routine_exercises')
    .filter((e) => e.routine_id === routineId)
    .sort((a, b) => Number(a.position) - Number(b.position));
}

function metaOf(
  e: ReplicaRow,
  tables: ReplicaTables,
  dateISO: string,
): ExerciseMeta {
  const mode = e.mode === 'time' ? 'time' : 'reps';
  const repMin = num(e.rep_min);
  const repMax = num(e.rep_max);
  const incrementKg = num(e.increment_kg);
  const history =
    mode === 'reps' ? exerciseHistory(tables, String(e.exercise), dateISO) : [];
  const hint =
    mode === 'reps' && repMin != null && repMax != null
      ? nextHint({ history, repMin, repMax, incrementKg })
      : null;
  return {
    routineExerciseId: e.id,
    restS: Number(e.rest_s ?? 0),
    mode,
    seconds: num(e.seconds),
    repMin,
    repMax,
    perSide: e.per_side === true,
    supersetGroup: e.superset_group == null ? null : String(e.superset_group),
    optional: e.optional === true,
    incrementKg,
    notes: e.notes == null ? null : String(e.notes),
    hint,
    last: lastSummary(history),
  };
}

function setPlan(m: ExerciseMeta): SetPlan {
  return {
    targetReps: m.hint?.reps ?? m.repMax,
    targetWeightKg: m.hint?.weightKg ?? null,
    hintWeightKg: m.hint?.weightKg ?? null,
    hintReps: m.hint?.reps ?? null,
  };
}

export function planWorkout(
  exercises: ReplicaRow[],
  tables: ReplicaTables,
  dateISO: string,
): WorkoutPlan {
  const meta = exercises.map((e) => metaOf(e, tables, dateISO));
  const planned = exercises.map((e, i) => ({
    exercise: String(e.exercise),
    routineExerciseId: e.id,
    sets: Array.from({ length: Number(e.sets) }, () => setPlan(meta[i]!)),
  }));
  return { planned, meta };
}
