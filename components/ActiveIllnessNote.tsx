import Link from 'next/link';
import {
  ILLNESS_KIND_LABELS,
  illnessDayCount,
  type IllnessSummary,
} from '@/lib/illness';
import { illnessDetail } from './IllnessSection';

// The active illness on the home page (MZY-647), so it is visible when
// planning the day. A "note" card as in the Figma home (dot, title, detail,
// chip link). Presentational: the home page passes the illnesses in.

export function ActiveIllnessNotes({
  illnesses,
  today,
}: {
  illnesses: IllnessSummary[];
  today: string;
}) {
  return (
    <>
      {illnesses.map((i) => (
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
