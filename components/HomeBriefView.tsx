import Link from 'next/link';
import {
  buildReminders,
  buildVerdict,
  dateLine,
  sessionTitle,
  type HomeBrief,
  type PlannedToday,
} from '@/lib/homeBrief';
import {
  ILLNESS_KIND_LABELS,
  illnessDayCount,
  type IllnessSummary,
} from '@/lib/illness';
import { ActiveIllnessNotes } from './ActiveIllnessNote';
import {
  HintNote,
  KneeNoteCard,
  LastActivityNote,
  RaceNote,
  WeekNote,
} from './HomeNotes';
import { ReadinessCard } from './ReadinessCard';

// The home page of approach D (MZY-615, Figma "Agon · App", Home): the date,
// a one-sentence verdict, reminders for data that has not arrived, and note
// cards. Presentational so it renders the same in tests and in the app.

function ReminderIcon({ k }: { k: 'sleep' | 'weight' }) {
  return k === 'sleep' ? (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="16" rx="4" />
      <path d="M9 9a3 3 0 0 1 6 0" />
    </svg>
  );
}

const SHORT: Record<'sleep' | 'weight', string> = {
  sleep: 'Sleep',
  weight: 'Weight',
};

function sessionChip(s: PlannedToday): { href: string; label: string } {
  return s.kind === 'lift'
    ? { href: '/lift', label: 'Open Lift →' }
    : { href: '/record', label: 'Record →' };
}

function SessionNote({ s }: { s: PlannedToday }) {
  const done = s.status === 'completed';
  const chip = sessionChip(s);
  return (
    <div className="note-card" data-testid="planned-session">
      <p className="note-title">
        <span className={`note-dot${done ? ' ok' : ''}`} aria-hidden />
        {s.description ?? sessionTitle(s)}
      </p>
      <p className="note-text">
        {done
          ? 'Done today.'
          : s.startTime
            ? `Planned for ${s.startTime}.`
            : 'Planned for today.'}
      </p>
      {!done && (
        <Link href={chip.href} className="note-chip">
          {chip.label}
        </Link>
      )}
    </div>
  );
}

function Heading({
  brief,
  illnesses,
  hour,
}: {
  brief: HomeBrief | null;
  illnesses: IllnessSummary[];
  hour: number;
}) {
  const first = illnesses[0];
  const illness = first
    ? {
        kind: ILLNESS_KIND_LABELS[first.kind].toLowerCase(),
        day: illnessDayCount(first.onsetDate, brief?.date ?? ''),
      }
    : null;
  const verdict = brief ? buildVerdict(brief.planned, hour, illness) : null;
  return (
    <>
      <p className="home-date">{brief ? dateLine(brief.date) : ' '}</p>
      <h1 className="home-verdict">
        {verdict
          ? verdict.map((p, n) =>
              p.accent ? (
                <span key={n} className="accent">
                  {p.text}
                </span>
              ) : (
                <span key={n}>{p.text}</span>
              ),
            )
          : 'Today’s plan is not available right now.'}
      </h1>
    </>
  );
}

function Reminders({ brief }: { brief: HomeBrief | null }) {
  const reminders = brief ? buildReminders(brief) : [];
  if (reminders.length === 0) return null;
  return (
    <div className="home-reminders" data-testid="reminders">
      {reminders.map((r) => (
        <Link
          key={r.key}
          href={r.href}
          className="home-reminder"
          title={r.label}
          aria-label={r.label}
        >
          <ReminderIcon k={r.key} />
          {SHORT[r.key]}
        </Link>
      ))}
    </div>
  );
}

export function HomeBriefView({
  brief,
  illnesses,
  hour,
  children,
}: {
  brief: HomeBrief | null;
  illnesses: IllnessSummary[];
  hour: number;
  /** Cards that load themselves (missed stops, unfinished recordings). */
  children?: React.ReactNode;
}) {
  const today = brief?.date ?? '';
  // The hint note already carries tonight's lift and its chip, so that lift
  // gets no separate session note (the Figma frame has none).
  const sessions =
    brief?.planned.filter(
      (s) => s.kind !== 'rest' && !(brief.hint && s.kind === 'lift'),
    ) ?? [];
  return (
    <>
      <Heading brief={brief} illnesses={illnesses} hour={hour} />
      <Reminders brief={brief} />
      {brief && (
        <ReadinessCard readiness={brief.readiness} sleep={brief.sleep} />
      )}
      <div className="home-notes">
        {brief?.race && <RaceNote race={brief.race} />}
        {sessions.map((s, n) => (
          <SessionNote key={n} s={s} />
        ))}
        {brief?.hint && <HintNote hint={brief.hint} />}
        {brief?.week && <WeekNote week={brief.week} today={today} />}
        {brief?.knee && <KneeNoteCard knee={brief.knee} />}
        <ActiveIllnessNotes illnesses={illnesses} today={today} />
        {brief?.lastActivity && (
          <LastActivityNote activity={brief.lastActivity} />
        )}
        {children}
      </div>
    </>
  );
}
