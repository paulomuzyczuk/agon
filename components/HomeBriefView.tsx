import Link from 'next/link';
import {
  buildReminders,
  buildVerdict,
  dateLine,
  sessionTitle,
  type HomeBrief,
  type PlannedToday,
  type SleepNight,
} from '@/lib/homeBrief';
import { fmtHoursMin } from '@/lib/sleepEntry';
import { ILLNESS_KIND_LABELS, illnessDayCount, type IllnessSummary } from '@/lib/illness';
import { ActiveIllnessNotes } from './ActiveIllnessNote';

// The home page of approach D (MZY-615, Figma "Agon · App", Home): the date,
// a one-sentence verdict, reminders for data that has not arrived, and note
// cards. Presentational so it renders the same in tests and in the app.

function ReminderIcon({ k }: { k: 'sleep' | 'weight' }) {
  return k === 'sleep' ? (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="4" />
      <path d="M9 9a3 3 0 0 1 6 0" />
    </svg>
  );
}

const SHORT: Record<'sleep' | 'weight', string> = { sleep: 'Sleep', weight: 'Weight' };

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Last night's sleep (Figma: hours, stage bar, bed to wake time). Staged only when the source stages it. */
function SleepCard({ sleep }: { sleep: SleepNight }) {
  const st = sleep.stages;
  const total = st ? st.deep + st.light + st.rem : 0;
  return (
    <div className="note-card sleep-card" data-testid="sleep-card">
      <div className="sleep-head">
        <span className="sleep-label">Last night{sleep.manual ? ' · logged by hand' : ''}</span>
        <span className="sleep-hours">{fmtHoursMin(sleep.minutes)}</span>
      </div>
      {st && total > 0 && (
        <div className="sleep-stages" aria-label="Sleep stages">
          <span className="deep" style={{ flex: st.deep }} />
          <span className="rem" style={{ flex: st.rem }} />
          <span className="light" style={{ flex: st.light }} />
        </div>
      )}
      {sleep.startAt && sleep.endAt && (
        <p className="note-text" style={{ marginBottom: 0 }}>
          {clock(sleep.startAt)} to {clock(sleep.endAt)}
          {st ? ` · deep ${fmtHoursMin(st.deep)}` : ''}
        </p>
      )}
      {sleep.napMinutes > 0 && (
        <p className="note-text" style={{ marginBottom: 0 }}>
          + nap {fmtHoursMin(sleep.napMinutes)}
        </p>
      )}
    </div>
  );
}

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
        {done ? 'Done today.' : s.startTime ? `Planned for ${s.startTime}.` : 'Planned for today.'}
      </p>
      {!done && (
        <Link href={chip.href} className="note-chip">
          {chip.label}
        </Link>
      )}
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
  const first = illnesses[0];
  const verdict = brief
    ? buildVerdict(
        brief.planned,
        hour,
        first
          ? { kind: ILLNESS_KIND_LABELS[first.kind].toLowerCase(), day: illnessDayCount(first.onsetDate, today) }
          : null,
      )
    : null;
  const reminders = brief ? buildReminders(brief) : [];
  const sessions = brief?.planned.filter((s) => s.kind !== 'rest') ?? [];

  return (
    <>
      <p className="home-date">{today ? dateLine(today) : ' '}</p>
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
      {reminders.length > 0 && (
        <div className="home-reminders" data-testid="reminders">
          {reminders.map((r) => (
            <Link key={r.key} href={r.href} className="home-reminder" title={r.label} aria-label={r.label}>
              <ReminderIcon k={r.key} />
              {SHORT[r.key]}
            </Link>
          ))}
        </div>
      )}
      {brief?.sleep && <SleepCard sleep={brief.sleep} />}
      <div className="home-notes">
        {sessions.map((s, n) => (
          <SessionNote key={n} s={s} />
        ))}
        <ActiveIllnessNotes illnesses={illnesses} today={today} />
        {children}
      </div>
    </>
  );
}
