'use client';

import { useEffect, useState } from 'react';
import type { IllnessSummary } from '@/lib/illness';
import { illnessesView } from '@/lib/sync/illnessView';
import { useReplica } from '@/lib/sync/useReplica';

// Active illnesses for the home page (MZY-647): from the device replica once it
// holds the data, from the server before that. A hint, never an error: a failed
// fetch just means none are shown.
export function useActiveIllnesses(): IllnessSummary[] {
  const replica = useReplica();
  const [fetched, setFetched] = useState<IllnessSummary[]>([]);

  useEffect(() => {
    fetch('/api/general-health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { activeIllnesses?: IllnessSummary[] } | null) =>
        setFetched(d?.activeIllnesses ?? []),
      )
      .catch(() => {});
  }, []);

  return replica.status.hydrated && replica.tables
    ? illnessesView(replica.tables).filter((i) => i.status !== 'resolved')
    : fetched;
}
