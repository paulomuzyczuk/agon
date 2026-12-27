'use client';

import { useEffect, useState } from 'react';
import type { PlannedLiftRef } from '@/lib/lifting/planned';

export interface PlannedLift extends PlannedLiftRef {
  description: string | null;
  startTime: string | null;
}

/** The plan's lift(s) for the athlete's local day (GET /api/lifting/today, cached by the service worker). */
export function usePlanned(today: string): PlannedLift[] {
  const [planned, setPlanned] = useState<PlannedLift[]>([]);
  useEffect(() => {
    fetch(`/api/lifting/today?date=${today}`)
      .then((r) =>
        r.ok ? (r.json() as Promise<{ planned: PlannedLift[] }>) : null,
      )
      .then((b) => b && setPlanned(b.planned))
      .catch(() => {}); // offline and never cached: workouts still start, just unlinked
  }, [today]);
  return planned;
}
