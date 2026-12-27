'use client';

import { useEffect, useState } from 'react';
import { subscribeOutbox } from '@/lib/outbox';
import { queuedActions } from '@/lib/syncDot';

// "offline · 3 queued" / "3 queued" / "synced" — the workout's view of the same
// outbox OutboxStatus shows globally.
export function SyncChip() {
  const [queued, setQueued] = useState(0);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    const unsub = subscribeOutbox((snap) =>
      setQueued(queuedActions(snap.entries)),
    );
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      unsub();
    };
  }, []);

  const text = [!online && 'offline', queued > 0 && `${queued} queued`]
    .filter(Boolean)
    .join(' · ');
  if (!text) return <span className="sync-chip ok">synced</span>;
  return <span className="sync-chip warn">{text}</span>;
}
