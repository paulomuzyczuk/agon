'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { listUnflushedRecordings } from '@/lib/liveRecordingDb';

// Replaces the old "Record activity" tile's badge (MZY-287): the recorder is
// reached from Sports > Record now, but a recording still in this device's
// IndexedDB buffer (a crash, an offline Stop) must not be forgotten. Renders
// nothing when there is none; the count is a hint, so a failure shows nothing.
export function UnfinishedRecordingNote() {
  const [unfinished, setUnfinished] = useState(0);

  useEffect(() => {
    if (typeof indexedDB === 'undefined') return;
    let cancelled = false;
    listUnflushedRecordings()
      .then((all) => {
        if (!cancelled) setUnfinished(all.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (unfinished === 0) return null;
  return (
    <div className="note-card" data-testid="unfinished-recording">
      <p className="note-title">
        <span className="note-dot" aria-hidden />
        {unfinished} unfinished recording{unfinished > 1 ? 's' : ''} on this
        device
      </p>
      <p className="note-text">Open the recorder to save or discard it.</p>
      <Link href="/record" className="note-chip">
        Open Record →
      </Link>
    </div>
  );
}
