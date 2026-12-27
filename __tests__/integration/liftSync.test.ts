import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { POST as push } from '@/app/api/sync/push/route';
import { GET as pull } from '@/app/api/sync/pull/route';
import { formatHlc } from '@/lib/sync/hlc';
import { insertLiftingSession } from '@/services/lifting';
import { closeReadPool } from '@/services/mcp/readonlyDb';

// MZY-522: the lifting tables replicate like the health ones — a live workout
// (session → exercise → sets with rest_s, hints, timed sets) round-trips
// through push/pull, and a Telegram-written session is stamped by the trigger.

const DATE = '2031-03-03';
const CODE = 'zz-lift-sync';
const T = Math.floor(Date.now() / 1000) * 1000 - 86_400_000;
const stamp = (n: number) =>
  formatHlc({ wall: T + n, counter: 0, node: 'phone' });

type M = {
  table: string;
  id: string;
  field: string;
  value: unknown;
  hlc: string;
  origin: 'human';
};
const row = (
  table: string,
  id: string,
  fields: Record<string, unknown>,
  n: number,
): M[] =>
  Object.entries(fields).map(([field, value]) => ({
    table,
    id,
    field,
    value,
    hlc: stamp(n),
    origin: 'human',
  }));

async function pushBatch(mutations: M[]) {
  const res = await push(
    new Request('http://localhost/api/sync/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mutations }),
    }),
  );
  expect(res.status).toBe(200);
  return (
    (await res.json()) as { results: { status: string; error?: string }[] }
  ).results;
}

async function pullSince(since: number) {
  const res = await pull(
    new Request(`http://localhost/api/sync/pull?since=${since}&limit=5000`),
  );
  return (await res.json()) as {
    changes: { table: string; row: Record<string, unknown> }[];
  };
}

async function currentSeq(): Promise<number> {
  const { rows } = await query<{ v: string }>(
    'SELECT last_value::text AS v FROM public.sync_seq_global',
  );
  return Number(rows[0]!.v);
}

async function cleanup() {
  await query('DELETE FROM public.lifting_sessions WHERE date = $1', [DATE]);
  await query('DELETE FROM public.lift_routines WHERE code = $1', [CODE]);
}

beforeAll(async () => {
  loadEnv();
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await closeDbPool();
  await closeReadPool();
});

describe('lifting tables replicate', () => {
  it('round-trips a routine and a live workout with rest, hint and timed-set fields', async () => {
    const [routine, prescribed, session, bench, plank, set1, set2, timed] =
      Array.from({ length: 8 }, () => crypto.randomUUID());
    const before = await currentSeq();
    const batch = [
      ...row(
        'lift_routines',
        routine!,
        {
          code: CODE,
          name: 'Test',
          kind: 'lift',
          weekdays: [2],
          active: true,
          deleted_at: null,
        },
        0,
      ),
      ...row(
        'lift_routine_exercises',
        prescribed!,
        {
          routine_id: routine,
          position: 1,
          exercise: 'Bench',
          sets: 2,
          rep_min: 8,
          rep_max: 8,
          rest_s: 120,
          increment_kg: 2.5,
          deleted_at: null,
        },
        1,
      ),
      ...row(
        'lifting_sessions',
        session!,
        {
          date: DATE,
          session_type: 'A',
          source: 'app',
          routine_id: routine,
          started_at: new Date(T).toISOString(),
          knee_check: 'fine',
          deleted_at: null,
        },
        2,
      ),
      ...row(
        'lifting_exercises',
        bench!,
        {
          session_id: session,
          exercise: 'Bench',
          exercise_order: 0,
          routine_exercise_id: prescribed,
          skipped: false,
          deleted_at: null,
        },
        3,
      ),
      ...row(
        'lifting_exercises',
        plank!,
        {
          session_id: session,
          exercise: 'Side plank',
          exercise_order: 1,
          deleted_at: null,
        },
        3,
      ),
      ...row(
        'lifting_sets',
        set1!,
        {
          exercise_id: bench,
          set_number: 1,
          reps: 8,
          weight_kg: 60,
          rpe: 8,
          rest_s: 94,
          hint_weight_kg: 60,
          hint_reps: 8,
          target_reps: 8,
          completed_at: new Date(T + 1000).toISOString(),
          deleted_at: null,
        },
        4,
      ),
      ...row(
        'lifting_sets',
        set2!,
        {
          exercise_id: bench,
          set_number: 2,
          reps: 7,
          weight_kg: 60,
          rest_s: null,
          deleted_at: null,
        },
        4,
      ),
      ...row(
        'lifting_sets',
        timed!,
        {
          exercise_id: plank,
          set_number: 1,
          reps: null,
          duration_s: 40,
          duration_other_side_s: 38,
          deleted_at: null,
        },
        4,
      ),
    ];
    const results = await pushBatch(batch);
    expect(results.filter((r) => r.status !== 'applied')).toEqual([]);

    const { rows } = await query<{
      rest_s: number | null;
      hint_weight_kg: string;
      source: string;
    }>(
      `SELECT s.rest_s, s.hint_weight_kg, ls.source FROM public.lifting_sets s
         JOIN public.lifting_exercises e ON e.id = s.exercise_id
         JOIN public.lifting_sessions ls ON ls.id = e.session_id
        WHERE ls.id = $1 AND s.set_number = 1 AND e.exercise_order = 0`,
      [session],
    );
    expect(rows).toEqual([
      { rest_s: 94, hint_weight_kg: '60.00', source: 'app' },
    ]);

    const pulled = (await pullSince(before)).changes.filter((c) =>
      [session, bench, set1, set2, timed, routine, prescribed].includes(
        c.row.id as string,
      ),
    );
    expect(new Set(pulled.map((c) => c.table))).toEqual(
      new Set([
        'lift_routines',
        'lift_routine_exercises',
        'lifting_sessions',
        'lifting_exercises',
        'lifting_sets',
      ]),
    );
    expect(pulled.find((c) => c.row.id === timed)!.row).toMatchObject({
      reps: null,
      duration_s: 40,
    });
  });

  it('a Telegram-style session written by the service is stamped and replicated', async () => {
    const { sessionId } = await insertLiftingSession({
      date: DATE,
      sessionType: 'B',
      durationMin: 50,
      perceivedEffort: 7,
      notes: null,
      exercises: [
        {
          exercise: 'Squat',
          notes: null,
          sets: [
            {
              reps: 5,
              weightKg: 100,
              rpe: null,
              restS: null,
              isWarmup: false,
              isFailure: false,
              notes: null,
            },
          ],
        },
      ],
    });
    const { rows } = await query<{
      sync_seq: string;
      source: string;
      edit_origin: string;
      field_hlc: Record<string, unknown>;
    }>(
      'SELECT sync_seq, source, edit_origin, field_hlc FROM public.lifting_sessions WHERE id = $1',
      [sessionId],
    );
    expect(rows[0]!.source).toBe('telegram');
    expect(Number(rows[0]!.sync_seq)).toBeGreaterThan(0);
    expect(rows[0]!.edit_origin).toBe('human');
    expect(rows[0]!.field_hlc).toHaveProperty('session_type');
  });

  it('rejects a bad knee_check and an unknown source per mutation', async () => {
    const session = crypto.randomUUID();
    const results = await pushBatch([
      ...row(
        'lifting_sessions',
        session,
        { date: DATE, session_type: 'A', knee_check: 'broken' },
        0,
      ),
      ...row(
        'lifting_sessions',
        crypto.randomUUID(),
        { date: DATE, session_type: 'A', source: 'carrier-pigeon' },
        0,
      ),
    ]);
    // Mutations are per field: the bad value is refused, the good ones apply.
    expect([results[2]!.status, results[5]!.status]).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(results[0]!.status).toBe('applied');
  });
});
