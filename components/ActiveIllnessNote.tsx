'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ILLNESS_KIND_LABELS,
  illnessDayCount,
  type IllnessSummary,
} from '@/lib/illness';
import { useReplica } from '@/lib/sync/useReplica';
import { illnessesView } from '@/lib/sync/illnessView';
import { illnessDetail } from './IllnessSection';
import { todayISO } from './generalHealthForm';

// The active illness on the home page (MZY-647), so it is visible when
// planning the day. A "note" card as in the Figma home (dot, title, detail,
// chip link). Renders nothing when no illness is active. Reads the device
// replica once it holds the data, the server before that.

export function ActiveIllnessNote() {
  const replica = useReplica();
  const [fetched, setFetched] = useState<IllnessSummary[]>([]);

  useEffect(() => {
    fetch('/api/general-health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { activeIllnesses?: IllnessSummary[] } | null) =>
        setFetched(d?.activeIllnesses ?? []),
      )
      .catch(() => {}); // a hint card: the Health page is the real view
  }, []);

  const active =
    replica.status.hydrated && replica.tables
      ? illnessesView(replica.tables).filter((i) => i.status !== 'resolved')
      : fetched;
  if (active.length === 0) return null;
  const today = todayISO();

  return (
    <>
      {active.map((i) => (
        <div key={i.id} className="note-card" data-testid="active-illness">
          <p className="note-title">
            <span className="note-dot" aria-hidden />
            {ILLNESS_KIND_LABELS[i.kind]}: day {illnessDayCount(i.onsetDate, today)},{' '}
            {i.status}
          </p>
          {illnessDetail(i) && <p className="note-text">{illnessDetail(i)}</p>}
          <Link href="/health" className="note-chip">
            Open health →
          </Link>
        </div>
      ))}
    </>
  );
}
