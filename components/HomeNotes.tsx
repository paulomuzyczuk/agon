import Link from 'next/link';
import type { HomeHintNote, KneeNote } from '@/lib/homeLift';
import { raceNote, type HomeRace } from '@/lib/homeRace';
import {
  dateLine,
  lastActivityText,
  weekNote,
  type LastActivity,
  type WeekDistance,
} from '@/lib/homeBrief';

// The weekly-distance and last-activity notes of the home page (MZY-615), in the
// Figma note style: a dot, a title, one muted line, a chip into the app.

export function WeekNote({
  week,
  today,
}: {
  week: WeekDistance;
  today: string;
}) {
  const n = weekNote(week, today);
  const done = week.plannedKm > 0 && week.doneKm >= week.plannedKm;
  return (
    <div className="note-card" data-testid="week-note">
      <p className="note-title">
        <span className={`note-dot${done ? ' ok' : ''}`} aria-hidden />
        {n.title}
      </p>
      <p className="note-text">{n.text}</p>
      <Link href="/run-compliance" className="note-chip">
        Open the plan →
      </Link>
    </div>
  );
}

const ACTIVITY_LINK: Record<
  LastActivity['kind'],
  { href: string; label: string }
> = {
  run: { href: '/runs', label: 'Open Runs →' },
  ride: { href: '/rides', label: 'Open Rides →' },
  lift: { href: '/lift', label: 'Open Lift →' },
};

export function LastActivityNote({ activity }: { activity: LastActivity }) {
  const chip = ACTIVITY_LINK[activity.kind];
  return (
    <div className="note-card" data-testid="last-activity">
      <p className="note-title">
        <span className="note-dot ok" aria-hidden />
        Last: {lastActivityText(activity)}
      </p>
      <p className="note-text">{dateLine(activity.date)}</p>
      <Link href={chip.href} className="note-chip">
        {chip.label}
      </Link>
    </div>
  );
}

export function RaceNote({ race }: { race: HomeRace }) {
  const n = raceNote(race);
  return (
    <div className="note-card" data-testid="race-countdown">
      <p className="note-title">
        <span
          className={`note-dot${race.phase === 'race_week' || race.phase === 'race_day' ? '' : ' ok'}`}
          aria-hidden
        />
        {n.title}
      </p>
      {n.lines.map((line, i) => (
        <p key={i} className="note-text">
          {line}
        </p>
      ))}
      <Link href="/run-compliance" className="note-chip">
        Open the plan →
      </Link>
    </div>
  );
}

/** Progress hint for tonight's lift (Figma: orange dot, chip into the lift). */
export function HintNote({ hint }: { hint: HomeHintNote }) {
  return (
    <div className="note-card" data-testid="hint-note">
      <p className="note-title">
        <span className="note-dot" aria-hidden />
        {hint.title}
      </p>
      <p className="note-text">{hint.text}</p>
      <Link href={`/lift/${hint.routine}`} className="note-chip">
        Open Lift {hint.routine} →
      </Link>
    </div>
  );
}

/** Knee check of the last lifts and the home-physio schedule. */
export function KneeNoteCard({ knee }: { knee: KneeNote }) {
  return (
    <div className="note-card" data-testid="knee-note">
      <p className="note-title">
        <span
          className={`note-dot${knee.attention ? '' : ' ok'}`}
          aria-hidden
        />
        {knee.title}
      </p>
      <p className="note-text">{knee.text}</p>
      {knee.physioChip && (
        <Link href="/lift/physio" className="note-chip">
          Log physio →
        </Link>
      )}
    </div>
  );
}
