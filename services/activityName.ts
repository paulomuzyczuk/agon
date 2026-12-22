import { query } from './db';
import { normalizeActivityName } from '../lib/activityName';

/**
 * Store the Save form's title on a run or ride (MZY-507). The title is the
 * athlete's, not a source's: upserts never write it, a blank/absent one leaves
 * a stored title alone, and a new non-blank one overwrites it.
 */
export async function saveActivityName(
  table: 'runs' | 'rides',
  id: string,
  rawName: string | undefined,
): Promise<void> {
  const name = normalizeActivityName(rawName);
  if (!name) return;
  await query(`UPDATE public.${table} SET name = $2 WHERE id = $1`, [id, name]);
}
