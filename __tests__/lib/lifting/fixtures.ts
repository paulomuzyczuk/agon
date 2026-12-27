import type { ReplicaRow, ReplicaTables } from '@/lib/sync/replicaState';

// Fictional replica for the lifting read-model tests.
export function tablesOf(
  rows: Record<string, Record<string, unknown>[]>,
): ReplicaTables {
  const t: ReplicaTables = {};
  for (const [name, list] of Object.entries(rows))
    t[name] = new Map(list.map((r) => [String(r.id), r as ReplicaRow]));
  return t;
}

let n = 0;
/** A logged session of one exercise: sets are [weightKg, reps, rpe?]. */
export function loggedSession(
  date: string,
  exercise: string,
  sets: [number, number, number?][],
) {
  const sid = `s${++n}`;
  const eid = `e${++n}`;
  return {
    session: {
      id: sid,
      date,
      created_at: `${date}T20:00:00Z`,
      deleted_at: null,
    },
    exercise: {
      id: eid,
      session_id: sid,
      exercise,
      skipped: false,
      deleted_at: null,
    },
    sets: sets.map(([w, r, rpe], i) => ({
      id: `set${++n}`,
      exercise_id: eid,
      set_number: i + 1,
      weight_kg: w,
      reps: r,
      rpe: rpe ?? null,
      is_warmup: false,
      deleted_at: null,
    })),
  };
}

export function replicaWith(
  sessions: ReturnType<typeof loggedSession>[],
  extra: Record<string, Record<string, unknown>[]> = {},
) {
  return tablesOf({
    lifting_sessions: sessions.map((s) => s.session),
    lifting_exercises: sessions.map((s) => s.exercise),
    lifting_sets: sessions.flatMap((s) => s.sets),
    ...extra,
  });
}
