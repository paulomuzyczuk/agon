import { submitRows } from '../sync/client';
import {
  clearActive,
  type ActiveKey,
  type ActiveSession,
} from './activeSession';
import { discardRows } from './liftRows';

/** Drop the unsaved workout: forget the local copy, tombstone its session on the server. */
export async function discardWorkout(
  a: ActiveSession,
  key: ActiveKey = 'current',
): Promise<void> {
  await clearActive(key);
  await submitRows({
    label: `Lift ${a.routineCode} discarded`,
    rows: discardRows(a.state, Date.now()),
  });
}
