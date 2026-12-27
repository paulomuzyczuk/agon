'use client';

import { useEffect, useState } from 'react';
import { loadActive, type ActiveSession } from '@/lib/lifting/activeSession';
import { useReplica } from '@/lib/sync/useReplica';
import { live } from '@/lib/sync/replicaState';

/** Routines from the device replica (so the lift pages work offline) plus the unsaved workout, if any. */
export function useLiftData() {
  const { tables, status } = useReplica();
  const [active, setActive] = useState<ActiveSession | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    loadActive()
      .catch(() => null)
      .then((a) => {
        setActive(a);
        setChecked(true);
      });
  }, []);

  const routines = tables ? live(tables, 'lift_routines') : [];
  return { tables, hydrated: status.hydrated, routines, active, checked };
}
