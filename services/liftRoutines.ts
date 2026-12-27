import { query, withTransaction } from './db';
import { withPositions, type Routine } from '../lib/lifting/routineFile';

// Persistence for the lifting/physio routine prescriptions (MZY-523), used by
// scripts/seed-lift-routines.ts. Idempotent on (routine code, position).

export interface ExistingRoutine {
  code: string;
  positions: number[];
}

export async function loadExistingRoutines(): Promise<
  Map<string, ExistingRoutine>
> {
  const { rows } = await query<{ code: string; positions: number[] | null }>(
    `SELECT r.code, array_remove(array_agg(e.position ORDER BY e.position), NULL) AS positions
       FROM public.lift_routines r
       LEFT JOIN public.lift_routine_exercises e ON e.routine_id = r.id AND e.deleted_at IS NULL
      WHERE r.deleted_at IS NULL
      GROUP BY r.code`,
  );
  return new Map(
    rows.map((r) => [r.code, { code: r.code, positions: r.positions ?? [] }]),
  );
}

/**
 * Upsert a routine and its exercises in one transaction. Updates the
 * prescription and clears a tombstone; `active` is only set on creation, and
 * logged sets (with their measured rest_s) are never touched.
 */
export async function upsertRoutine(r: Routine): Promise<void> {
  await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO public.lift_routines (code, name, kind, weekdays, ends_on, notes)
       VALUES ($1, $2, $3, $4::smallint[], $5, $6)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name, kind = EXCLUDED.kind, weekdays = EXCLUDED.weekdays,
             ends_on = EXCLUDED.ends_on, notes = EXCLUDED.notes, deleted_at = NULL
       RETURNING id`,
      [r.code, r.name, r.kind, r.weekdays, r.endsOn, r.notes],
    );
    const routineId = rows[0]!.id;
    for (const e of withPositions(r)) {
      await client.query(
        `INSERT INTO public.lift_routine_exercises
           (routine_id, position, exercise, mode, sets, rep_min, rep_max, seconds, rest_s,
            per_side, superset_group, increment_kg, optional, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (routine_id, position) DO UPDATE
           SET exercise = EXCLUDED.exercise, mode = EXCLUDED.mode, sets = EXCLUDED.sets,
               rep_min = EXCLUDED.rep_min, rep_max = EXCLUDED.rep_max,
               seconds = EXCLUDED.seconds, rest_s = EXCLUDED.rest_s,
               per_side = EXCLUDED.per_side, superset_group = EXCLUDED.superset_group,
               increment_kg = EXCLUDED.increment_kg, optional = EXCLUDED.optional,
               notes = EXCLUDED.notes, deleted_at = NULL`,
        [
          routineId,
          e.position,
          e.exercise,
          e.mode,
          e.sets,
          e.repMin,
          e.repMax,
          e.seconds,
          e.restS,
          e.perSide,
          e.supersetGroup,
          e.incrementKg,
          e.optional,
          e.notes,
        ],
      );
    }
  });
}
