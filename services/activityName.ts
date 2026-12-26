import { query } from './db';
import { normalizeActivityName } from '../lib/activityName';
import { suggestNameFor } from './activityNameBackfill';

const TYPE = { runs: 'run', rides: 'ride' } as const;

/**
 * Store the Save form's title on a run or ride (MZY-507). The title is the
 * athlete's, not a source's: upserts never write it, and a new non-blank one
 * overwrites it. With no title typed, the activity gets a generated one with
 * its intensity ("Easy Friday Afternoon Ride") — but only while it has none,
 * so a retried flush never replaces a title already stored.
 */
export async function saveActivityName(
  table: 'runs' | 'rides',
  id: string,
  rawName: string | undefined,
): Promise<void> {
  const name = normalizeActivityName(rawName);
  if (name) {
    await query(`UPDATE public.${table} SET name = $2 WHERE id = $1`, [
      id,
      name,
    ]);
    return;
  }
  const generated = await suggestNameFor(TYPE[table], id);
  if (!generated) return;
  await query(
    `UPDATE public.${table} SET name = $2 WHERE id = $1 AND name IS NULL`,
    [id, generated],
  );
}
