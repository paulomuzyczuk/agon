import { query } from './db';
import { getAthleteProfile } from '../lib/athleteProfile';
import {
  previousTitleForms,
  suggestBackfillName,
  type BackfillCandidate,
  type BackfillRow,
} from '../lib/activityNameBackfill';
import type { NamedActivityType } from '../lib/activityName';
import type { IntensityContext, SpeedHrFit } from '../lib/activityIntensity';

// MZY-509 DB half of scripts/backfill-activity-names.ts: read the unnamed
// runs/rides with a proposed name, and write names ONLY where still NULL.

const TABLE: Record<NamedActivityType, 'runs' | 'rides'> = {
  run: 'runs',
  ride: 'rides',
};

interface Row {
  id: string;
  name: string | null;
  date: string;
  started_at_ms: string | null;
  distance_km: number;
  avg_hr: number | null;
  perceived_effort: number | null;
  speed_kmh: number;
}

/** A real (not hand-estimated) avg HR, per table. */
const REAL_HR: Record<NamedActivityType, string> = {
  run: 'NOT avg_hr_estimated',
  ride: "NOT ('avg_hr' = ANY(estimated_fields))",
};

/** Minimum activities with a real HR before a speed→HR line is trusted. */
const MIN_FIT_ROWS = 8;

/**
 * Least-squares line avg HR ~ average speed over this type's activities that
 * have a measured HR; the fallback for activities with no HR and no RPE.
 */
async function speedHrFit(type: NamedActivityType): Promise<SpeedHrFit | null> {
  const { rows } = await query<{
    n: string;
    slope: number | null;
    intercept: number | null;
  }>(
    `SELECT count(*)::text AS n,
            regr_slope(avg_hr, speed)     AS slope,
            regr_intercept(avg_hr, speed) AS intercept
       FROM (SELECT avg_hr::float8 AS avg_hr,
                    distance_km::float8 / (duration_s / 3600.0) AS speed
               FROM public.${TABLE[type]}
              WHERE avg_hr IS NOT NULL AND ${REAL_HR[type]}) t`,
  );
  const r = rows[0];
  if (
    !r ||
    Number(r.n) < MIN_FIT_ROWS ||
    r.slope == null ||
    r.intercept == null
  ) {
    return null;
  }
  return { slope: r.slope, intercept: r.intercept };
}

interface Loaded {
  cand: BackfillCandidate;
  row: Row;
}

/** Rows (named or not) as name-suggestion candidates, with the shared context. */
async function load(
  type: NamedActivityType,
  where: string,
  params: unknown[] = [],
): Promise<{ items: Loaded[]; timeZone: string; intensity: IntensityContext }> {
  const { rows } = await query<Row>(
    `SELECT id::text, name, to_char(date, 'YYYY-MM-DD') AS date,
            (extract(epoch FROM started_at) * 1000)::bigint::text AS started_at_ms,
            distance_km::float8 AS distance_km,
            avg_hr, perceived_effort,
            distance_km::float8 / (duration_s / 3600.0) AS speed_kmh
       FROM public.${TABLE[type]}
      WHERE ${where}
      ORDER BY date, started_at NULLS LAST, id`,
    params,
  );
  const { timeZone, hrMax, hrRest } = getAthleteProfile();
  const intensity: IntensityContext = {
    hrMax,
    hrRest,
    speedHrFit: await speedHrFit(type),
  };
  const items = rows.map((row) => ({
    row,
    cand: {
      type,
      id: row.id,
      date: row.date,
      startedAtMs: row.started_at_ms == null ? null : Number(row.started_at_ms),
      distanceKm: row.distance_km,
      effort: {
        avgHr: row.avg_hr,
        perceivedEffort: row.perceived_effort,
        speedKmh: row.speed_kmh,
      },
    },
  }));
  return { items, timeZone, intensity };
}

const roundKm = (km: number): number => Math.round(km * 10) / 10;

export async function listUnnamed(
  type: NamedActivityType,
): Promise<BackfillRow[]> {
  const { items, timeZone, intensity } = await load(type, 'name IS NULL');
  return items.map(({ cand }) => ({
    type,
    id: cand.id,
    date: cand.date,
    km: roundKm(cand.distanceKm),
    name: suggestBackfillName(cand, timeZone, intensity),
  }));
}

export interface RefreshItem {
  type: NamedActivityType;
  id: string;
  /** The stored, generated (intensity-less) title this row still has. */
  from: string;
  name: string;
}

/**
 * Rows whose stored title is exactly the old generated form (no intensity):
 * a hand-edited or already-refreshed title does not match and is skipped.
 */
export async function listRefreshable(
  type: NamedActivityType,
): Promise<RefreshItem[]> {
  const { items, timeZone, intensity } = await load(type, 'name IS NOT NULL');
  const out: RefreshItem[] = [];
  for (const { cand, row } of items) {
    if (!previousTitleForms(cand, timeZone, intensity).includes(row.name!)) {
      continue;
    }
    out.push({
      type,
      id: cand.id,
      from: row.name!,
      name: suggestBackfillName(cand, timeZone, intensity),
    });
  }
  return out;
}

/** Compare-and-set: only rows still holding the generated title change. */
export async function applyRefreshes(items: RefreshItem[]): Promise<number> {
  let changed = 0;
  for (const it of items) {
    const res = await query(
      `UPDATE public.${TABLE[it.type]} SET name = $2
        WHERE id = $1::uuid AND name = $3 RETURNING id`,
      [it.id, it.name, it.from],
    );
    changed += res.rows.length;
  }
  return changed;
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

/**
 * The generated title for one saved activity ("Easy Friday Afternoon Ride"),
 * from its recorded effort — what the Save form leaves to the server.
 */
export async function suggestNameFor(
  type: NamedActivityType,
  id: string,
): Promise<string | null> {
  const { items, timeZone, intensity } = await load(type, 'id = $1::uuid', [
    id,
  ]);
  const one = items[0];
  return one ? suggestBackfillName(one.cand, timeZone, intensity) : null;
}
