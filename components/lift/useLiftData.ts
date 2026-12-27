'use client';

import { useEffect, useState } from 'react';
import { loadActive, type ActiveSession } from '@/lib/lifting/activeSession';
import { useReplica } from '@/lib/sync/useReplica';
import { live, type ReplicaRow } from '@/lib/sync/replicaState';
import { submitRows } from '@/lib/sync/client';
import { expiredRoutineIds } from '@/lib/lifting/history';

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

/** A routine past its end date (the marathon) deactivates itself — once per device, then the replica says inactive. */
export function useRetireExpired(routines: ReplicaRow[], today: string) {
  const key = expiredRoutineIds(routines, today).join(',');
  useEffect(() => {
    if (!key) return;
    void submitRows({
      label: 'Routine ended',
      rows: key.split(',').map((id) => ({
        table: 'lift_routines',
        id,
        values: { active: false },
      })),
    }).catch(() => {});
  }, [key]);
}
