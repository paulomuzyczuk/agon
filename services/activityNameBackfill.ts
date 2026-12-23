import { query } from './db';
import { getAthleteProfile } from '../lib/athleteProfile';
import {
  suggestBackfillName,
  type BackfillRow,
} from '../lib/activityNameBackfill';
import type { NamedActivityType } from '../lib/activityName';

// MZY-509 DB half of scripts/backfill-activity-names.ts: read the unnamed
// runs/rides with a proposed name, and write names ONLY where still NULL.

const TABLE: Record<NamedActivityType, 'runs' | 'rides'> = {
  run: 'runs',
  ride: 'rides',
};

interface Row {
  id: string;
  date: string;
  started_at_ms: string | null;
  distance_km: number;
}

export async function listUnnamed(
  type: NamedActivityType,
): Promise<BackfillRow[]> {
  const { rows } = await query<Row>(
    `SELECT id::text, to_char(date, 'YYYY-MM-DD') AS date,
            (extract(epoch FROM started_at) * 1000)::bigint::text AS started_at_ms,
            distance_km::float8 AS distance_km
       FROM public.${TABLE[type]}
      WHERE name IS NULL
      ORDER BY date, started_at NULLS LAST, id`,
  );
  const { timeZone } = getAthleteProfile();
  return rows.map((r) => ({
    type,
    id: r.id,
    date: r.date,
    km: Math.round(r.distance_km * 10) / 10,
    name: suggestBackfillName(
      {
        type,
        id: r.id,
        date: r.date,
        startedAtMs: r.started_at_ms == null ? null : Number(r.started_at_ms),
        distanceKm: r.distance_km,
      },
      timeZone,
    ),
  }));
}

/** Names only where still NULL; returns how many rows changed. */
export async function applyNames(
  items: Array<{ type: NamedActivityType; id: string; name: string }>,
): Promise<number> {
  let changed = 0;
  for (const it of items) {
    const res = await query(
      `UPDATE public.${TABLE[it.type]} SET name = $2
        WHERE id = $1::uuid AND name IS NULL RETURNING id`,
      [it.id, it.name],
    );
    changed += res.rows.length;
  }
  return changed;
}
