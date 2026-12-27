import { z } from 'zod';

// A lifting/physio routine kept outside the repo as a gitignored JSON file
// (data/lift-routines.local.json — the prescriptions are personal) and loaded
// into lift_routines / lift_routine_exercises by scripts/seed-lift-routines.ts
// (MZY-523). Pure half, unit-tested. An exercise's position is its place in the
// array (1-based), so re-seeding the same file is idempotent on
// (routine code, position).

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const RoutineExerciseSchema = z
  .object({
    exercise: z.string().min(1),
    mode: z.enum(['reps', 'time']).default('reps'),
    sets: z.number().int().min(1),
    repMin: z.number().int().min(0).nullable().default(null),
    repMax: z.number().int().min(0).nullable().default(null),
    /** Timed exercises: seconds of work per set. */
    seconds: z.number().int().min(1).nullable().default(null),
    /** Prescribed rest after a set, seconds. The measured rest is stored per set, never this. */
    restS: z.number().int().min(0),
    perSide: z.boolean().default(false),
    supersetGroup: z.string().min(1).nullable().default(null),
    incrementKg: z.number().positive().nullable().default(null),
    optional: z.boolean().default(false),
    notes: z.string().nullable().default(null),
  })
  .superRefine((e, ctx) => {
    if (e.mode === 'time') {
      if (e.seconds == null)
        ctx.addIssue({
          code: 'custom',
          message: `${e.exercise}: a timed exercise needs "seconds"`,
        });
      return;
    }
    if (e.repMin == null || e.repMax == null || e.repMin > e.repMax)
      ctx.addIssue({
        code: 'custom',
        message: `${e.exercise}: a rep exercise needs repMin <= repMax (got ${e.repMin}..${e.repMax})`,
      });
  });

export const RoutineSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(['lift', 'physio']),
  /** 1 = Monday .. 7 = Sunday. */
  weekdays: z.array(z.number().int().min(1).max(7)).max(7),
  endsOn: DATE.nullable().default(null),
  notes: z.string().nullable().default(null),
  exercises: z.array(RoutineExerciseSchema).min(1),
});

export const RoutineFileSchema = z
  .object({ routines: z.array(RoutineSchema).min(1) })
  .superRefine((f, ctx) => {
    const seen = new Set<string>();
    for (const r of f.routines) {
      if (seen.has(r.code))
        ctx.addIssue({
          code: 'custom',
          message: `duplicate routine code "${r.code}"`,
        });
      seen.add(r.code);
    }
  });

export type RoutineExercise = z.infer<typeof RoutineExerciseSchema>;
export type Routine = z.infer<typeof RoutineSchema>;

export interface ExerciseRow extends RoutineExercise {
  position: number;
}

/** Exercises with their 1-based position (array order). */
export function withPositions(r: Routine): ExerciseRow[] {
  return r.exercises.map((e, i) => ({ ...e, position: i + 1 }));
}

/** One line per routine for the dry run. */
export function describeRoutine(r: Routine): string {
  const optional = r.exercises.filter((e) => e.optional).length;
  const days = r.weekdays.length ? r.weekdays.join('/') : '-';
  return (
    `${r.code} ${r.kind} "${r.name}" days ${days}` +
    `${r.endsOn ? ` until ${r.endsOn}` : ''}: ${r.exercises.length} exercises` +
    `${optional ? ` (${optional} optional)` : ''}`
  );
}
