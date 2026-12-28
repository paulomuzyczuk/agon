import { query, withTransaction } from './db';
import type { ClientRowKeys } from './clientWrite';
import {
  cleanSymptoms,
  type IllnessKind,
  type IllnessStatus,
  type IllnessSummary,
  type IllnessTested,
} from '../lib/illness';

// Illness log (MZY-647): colds, flus and the like, from onset to recovery.
// Mirrors services/injuries.ts — a parent row plus a dated timeline
// (illness_updates), idempotent replays through client ids. Distinct from
// injuries: an illness has symptoms, a fever and a clear start and end.

export interface IllnessInput extends ClientRowKeys {
  onsetDate: string;
  kind: IllnessKind;
  severity?: number | null; // 1-10, at the worst point
  feverCMax?: number | null;
  symptoms?: string[];
  tested?: IllnessTested;
  testType?: string | null;
  notes?: string | null;
}

/** Log a new illness. */
export async function logIllness(input: IllnessInput): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.illnesses
       (onset_date, kind, severity, fever_c_max, symptoms, tested, test_type, notes, id, created_at)
     VALUES ($1,$2,$3,$4,$5::text[],$6,$7,$8, COALESCE($9::uuid, gen_random_uuid()), COALESCE($10::timestamptz, now()))
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    [
      input.onsetDate,
      input.kind,
      input.severity ?? null,
      input.feverCMax ?? null,
      cleanSymptoms(input.symptoms ?? []),
      input.tested ?? 'none',
      input.testType ?? null,
      input.notes ?? null,
      input.id ?? null,
      input.capturedAt ?? null,
    ],
  );
  return rows[0]?.id ?? input.id!; // no row back = replay of a client write
}

/**
 * Append a check-in. A status moves the illness on: 'resolved' stamps
 * illnesses.resolved_date, any other status clears it (a relapse reopens the
 * illness). A severity worse than the recorded peak raises it, so
 * illnesses.severity stays "how bad it got at its worst".
 */
export async function addIllnessUpdate(
  input: ClientRowKeys & {
    illnessId: string;
    date: string;
    severity?: number | null;
    status?: IllnessStatus | null;
    notes?: string | null;
  },
): Promise<string> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO public.illness_updates (illness_id, date, severity, status, notes, id, created_at)
       VALUES ($1,$2,$3,$4,$5, COALESCE($6::uuid, gen_random_uuid()), COALESCE($7::timestamptz, now()))
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [
        input.illnessId,
        input.date,
        input.severity ?? null,
        input.status ?? null,
        input.notes ?? null,
        input.id ?? null,
        input.capturedAt ?? null,
      ],
    );
    // A replay (no row back) must not re-apply the status: a later update
    // may have moved the illness on since.
    if (!rows[0]) return input.id!;
    if (input.status) {
      await client.query(
        `UPDATE public.illnesses
            SET status = $2,
                resolved_date = CASE WHEN $2 = 'resolved' THEN $3::date ELSE NULL END
          WHERE id = $1`,
        [input.illnessId, input.status, input.date],
      );
    }
    if (input.severity != null) {
      await client.query(
        `UPDATE public.illnesses SET severity = $2
          WHERE id = $1 AND (severity IS NULL OR severity < $2)`,
        [input.illnessId, input.severity],
      );
    }
    return rows[0]!.id;
  });
}

interface IllnessRow {
  id: string;
  onset_date: string;
  kind: IllnessKind;
  severity: number | null;
  status: IllnessStatus;
  resolved_date: string | null;
  fever_c_max: string | null;
  symptoms: string[];
  tested: IllnessTested;
  test_type: string | null;
  notes: string | null;
}

const ILLNESS_COLUMNS = `id, to_char(onset_date,'YYYY-MM-DD') AS onset_date, kind, severity, status,
       to_char(resolved_date,'YYYY-MM-DD') AS resolved_date, fever_c_max, symptoms, tested, test_type, notes`;

/** Illnesses, most recent onset first. `status` filters (default: all). */
export async function listIllnesses(
  status?: IllnessStatus,
): Promise<IllnessSummary[]> {
  const { rows } = await query<IllnessRow>(
    `SELECT ${ILLNESS_COLUMNS}
       FROM public.illnesses
      WHERE deleted_at IS NULL ${status ? 'AND status = $1' : ''}
      ORDER BY onset_date DESC, created_at DESC`,
    status ? [status] : [],
  );
  return rows.map((r) => ({
    id: r.id,
    onsetDate: r.onset_date,
    kind: r.kind,
    severity: r.severity,
    status: r.status,
    resolvedDate: r.resolved_date,
    feverCMax: r.fever_c_max == null ? null : Number(r.fever_c_max),
    symptoms: r.symptoms ?? [],
    tested: r.tested,
    testType: r.test_type,
    notes: r.notes,
  }));
}
