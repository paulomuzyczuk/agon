'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { submitRows } from '../sync/client';
import { changedRows } from './liftRows';
import {
  loadActive,
  saveActive,
  type ActiveKey,
  type ActiveSession,
} from './activeSession';
import { workoutReducer, type WorkoutAction } from './workoutState';

// The workout screens' state (MZY-524): the active session from IndexedDB, and
// dispatch(): reduce, show, persist, THEN queue the changed rows. Persisting
// comes first and is awaited before the outbox write, and writes are chained so
// they land in order — a crash between the two loses a queued row at worst
// (the next dispatch re-derives nothing, but the set is still in the saved
// state and the summary re-queues unsynced work), never the workout itself.

export function useActiveWorkout(key: ActiveKey = 'current') {
  const [active, setActive] = useState<ActiveSession | null>(null);
  const [loading, setLoading] = useState(true);
  const ref = useRef<ActiveSession | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    loadActive(key)
      .catch(() => null)
      .then((a) => {
        if (cancelled) return;
        ref.current = a;
        setActive(a);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const dispatch = useCallback(
    (...actions: WorkoutAction[]) => {
      const prev = ref.current;
      if (!prev) return;
      const state = actions.reduce(workoutReducer, prev.state);
      const next = { ...prev, state };
      ref.current = next;
      setActive(next);
      const rows = changedRows(prev.state, state);
      chain.current = chain.current
        .then(() => saveActive(next, key))
        .then(() =>
          rows.length > 0
            ? submitRows({ label: `Lift · ${next.routineCode}`, rows })
            : undefined,
        )
        .catch(() => undefined); // the in-memory state stays authoritative; the next write retries persisting
    },
    [key],
  );

  /** Adopt a workout created elsewhere (beginWorkout) as the active one. */
  const adopt = useCallback((a: ActiveSession) => {
    ref.current = a;
    setActive(a);
  }, []);

  return { active, loading, dispatch, adopt };
}
