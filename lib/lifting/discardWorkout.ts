import { submitRows } from '../sync/client';
import { clearActive, type ActiveSession } from './activeSession';
import { discardRows } from './liftRows';

/** Drop the unsaved workout: forget the local copy, tombstone its session on the server. */
export async function discardWorkout(a: ActiveSession): Promise<void> {
  await clearActive();
  await submitRows({
    label: `Lift ${a.routineCode} discarded`,
    rows: discardRows(a.state, Date.now()),
  });
}
