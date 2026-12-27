import type { ReplicaRow, ReplicaTables } from '../sync/replicaState';
import { submitRows } from '../sync/client';
import {
  saveActive,
  type ActiveKey,
  type ActiveSession,
} from './activeSession';
import { startRows } from './liftRows';
import { planWorkout, routineExercises } from './sessionSetup';
import { startWorkout } from './workoutState';

/**
 * Create the workout for a routine: build the plan (with hints) from the
 * replica, persist it to IndexedDB FIRST, then queue the session and exercise
 * rows. Works offline. Returns the saved session.
 */
export async function beginWorkout(
  routine: ReplicaRow,
  tables: ReplicaTables,
  dateISO: string,
  plannedSessionId: string | null,
  key: ActiveKey = 'current',
): Promise<ActiveSession> {
  const { planned, meta } = planWorkout(
    routineExercises(tables, routine.id),
    tables,
    dateISO,
  );
  const state = startWorkout(crypto.randomUUID(), Date.now(), planned, () =>
    crypto.randomUUID(),
  );
  const active: ActiveSession = {
    version: 1,
    routineId: routine.id,
    routineCode: String(routine.code),
    routineName: String(routine.name),
    date: dateISO,
    plannedSessionId,
    state,
    meta,
  };
  await saveActive(active, key);
  await submitRows({
    label: `Lift ${active.routineCode} started`,
    rows: startRows(state, {
      date: dateISO,
      routineId: routine.id,
      sessionType: active.routineCode,
      plannedSessionId,
    }),
  });
  return active;
}
