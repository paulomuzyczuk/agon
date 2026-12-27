import type { ExerciseMeta } from './sessionSetup';
import type { WorkoutState } from './workoutState';

// The workout in progress, kept in IndexedDB (MZY-524). Same write-ahead idea
// as lib/liveRecordingDb.ts: the state is written BEFORE anything that awaits
// the network, so a killed tab, a crash or a dead battery resumes at the same
// set. One active workout at a time (key "current"); it stays until the
// summary is saved, so a finished-but-unsaved workout is not lost either.
// IndexedDB surface: exercised live, not unit-tested (the state is pure JSON
// and round-trips in the reducer tests).

export interface ActiveSession {
  version: 1;
  routineId: string;
  routineCode: string;
  routineName: string;
  /** Athlete-local date the workout started on. */
  date: string;
  plannedSessionId: string | null;
  state: WorkoutState;
  /** Prescription per exercise, index-aligned with state.exercises. */
  meta: ExerciseMeta[];
}

const DB_NAME = 'agon-lift-active';
const STORE = 'active';
/** Storage keys: the workout in progress and the home-physio checklist are independent. */
export type ActiveKey = 'current' | 'physio';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE))
        req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const r = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(r.result);
      tx.onerror = () =>
        reject(tx.error ?? new Error('active session transaction failed'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('active session transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export function saveActive(
  a: ActiveSession,
  key: ActiveKey = 'current',
): Promise<unknown> {
  return run('readwrite', (s) => s.put(a, key));
}

export async function loadActive(
  key: ActiveKey = 'current',
): Promise<ActiveSession | null> {
  if (typeof indexedDB === 'undefined') return null;
  const a = await run<ActiveSession | undefined>('readonly', (s) => s.get(key));
  return a && a.version === 1 ? a : null;
}

export function clearActive(key: ActiveKey = 'current'): Promise<unknown> {
  return run('readwrite', (s) => s.delete(key));
}
