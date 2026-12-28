'use client';

import { useState } from 'react';
import {
  CHANNEL_LABELS,
  LINK_CHOICES,
  SKIP_CHOICES,
  WEEKDAY_LABELS,
  checkReminder,
  clock,
  type Channel,
  type ReminderRule,
  type ScheduleMode,
  type SkipRule,
} from '@/lib/reminders';
import { submitRows } from '@/lib/sync/client';
import { reminderRows } from '@/lib/sync/entryRows';
import { SubmitRow, todayISO } from './generalHealthForm';

// The reminder builder (MZY-649): what to say, when, on which days, and when not
// to bother. Saved through the outbox like every other entry, so it works
// offline and reaches the server's reminder loop when it syncs.

// Monday first, as the week is read; values are the JS weekday (0 = Sunday).
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const MODES = [
  ['daily', 'Every day'],
  ['weekly', 'Chosen days'],
  ['once', 'One date'],
] as const;

function ModeChips({
  mode,
  onPick,
}: {
  mode: ScheduleMode;
  onPick: (m: ScheduleMode) => void;
}) {
  return (
    <div className="ill-chips" role="group" aria-label="Schedule">
      {MODES.map(([m, label]) => (
        <button
          key={m}
          type="button"
          className={`ill-chip${mode === m ? ' on' : ''}`}
          aria-pressed={mode === m}
          onClick={() => onPick(m)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function DayChips({
  days,
  onToggle,
}: {
  days: number[];
  onToggle: (d: number) => void;
}) {
  return (
    <div
      className="ill-chips"
      role="group"
      aria-label="Days of the week"
      style={{ marginTop: '0.5rem' }}
    >
      {DAY_ORDER.map((d) => (
        <button
          key={d}
          type="button"
          className={`ill-chip${days.includes(d) ? ' on' : ''}`}
          aria-pressed={days.includes(d)}
          onClick={() => onToggle(d)}
        >
          {WEEKDAY_LABELS[d]}
        </button>
      ))}
    </div>
  );
}

interface Initial {
  title: string;
  message: string;
  mode: ScheduleMode;
  days: number[];
  onceDate: string;
  timeOfDay: string;
  skipIf: SkipRule;
  link: string | null;
  channels: Channel[];
}

/** The form's starting values: a rule being edited, or the defaults for a new one. */
function initialValues(r: ReminderRule | null): Initial {
  if (!r) {
    return {
      title: '',
      message: '',
      mode: 'daily',
      days: [],
      onceDate: todayISO(),
      timeOfDay: '09:00',
      skipIf: 'none',
      link: null,
      channels: ['telegram'],
    };
  }
  return {
    title: r.title,
    message: r.message ?? '',
    mode: initialMode(r),
    days: r.daysOfWeek,
    onceDate: r.onceDate ?? todayISO(),
    timeOfDay: clock(r.timeOfDay),
    skipIf: r.skipIf,
    link: r.link,
    channels: r.channels,
  };
}

function initialMode(r: ReminderRule | null): ScheduleMode {
  if (r?.onceDate) return 'once';
  return r && r.daysOfWeek.length > 0 ? 'weekly' : 'daily';
}

export function ReminderForm({
  editing,
  onDone,
}: {
  editing: ReminderRule | null;
  onDone: () => void;
}) {
  const init = initialValues(editing);
  const [title, setTitle] = useState(init.title);
  const [message, setMessage] = useState(init.message);
  const [mode, setMode] = useState<ScheduleMode>(init.mode);
  const [days, setDays] = useState<number[]>(init.days);
  const [onceDate, setOnceDate] = useState(init.onceDate);
  const [timeOfDay, setTimeOfDay] = useState(init.timeOfDay);
  const [skipIf, setSkipIf] = useState<SkipRule>(init.skipIf);
  const [link, setLink] = useState<string | null>(init.link);
  const [channels, setChannels] = useState<Channel[]>(init.channels);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleChannel = (c: Channel) =>
    setChannels((cur) =>
      cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c],
    );
  const toggleDay = (d: number) =>
    setDays((cur) =>
      cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d],
    );

  async function submit() {
    const problem = checkReminder({
      title,
      message,
      mode,
      days,
      onceDate,
      timeOfDay,
      channels,
    });
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const result = await submitRows({
        label: `Reminder: ${title.trim()}`,
        rows: reminderRows(
          {
            title,
            message,
            daysOfWeek: mode === 'weekly' ? days : [],
            onceDate: mode === 'once' ? onceDate : null,
            timeOfDay,
            skipIf,
            link,
            channels,
            enabled: editing?.enabled ?? true,
          },
          editing?.id ?? null,
          () => crypto.randomUUID(),
        ),
      });
      if (result.state === 'rejected') throw new Error(result.error);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'save failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="card hc-form"
      style={{ marginTop: '1rem' }}
      id="reminder-form"
    >
      <h2 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>
        {editing ? 'Edit reminder' : 'New reminder'}
      </h2>
      <div className="hc-field">
        <label>Title</label>
        <input
          placeholder="e.g. Log last night's sleep"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="hc-field">
        <label>Message (optional)</label>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>
      <div className="hc-field">
        <label>When</label>
        <ModeChips mode={mode} onPick={setMode} />
      </div>
      {mode === 'weekly' && <DayChips days={days} onToggle={toggleDay} />}
      <div className="hc-row">
        {mode === 'once' && (
          <div className="hc-field">
            <label>Date</label>
            <input
              type="date"
              value={onceDate}
              onChange={(e) => setOnceDate(e.target.value)}
            />
          </div>
        )}
        <div className="hc-field">
          <label>Time</label>
          <input
            type="time"
            value={timeOfDay}
            onChange={(e) => setTimeOfDay(e.target.value)}
          />
        </div>
      </div>
      <div className="hc-field">
        <label>Skip it when</label>
        <select
          value={skipIf}
          onChange={(e) => setSkipIf(e.target.value as SkipRule)}
        >
          {SKIP_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="hc-field">
        <label>Link to</label>
        <select
          value={link ?? ''}
          onChange={(e) => setLink(e.target.value || null)}
        >
          {LINK_CHOICES.map((c) => (
            <option key={c.label} value={c.value ?? ''}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="hc-field">
        <label>Notify me on</label>
        <div className="ill-chips" role="group" aria-label="Notify me on">
          {(['telegram', 'device'] as const).map((c) => (
            <button
              key={c}
              type="button"
              className={`ill-chip${channels.includes(c) ? ' on' : ''}`}
              aria-pressed={channels.includes(c)}
              onClick={() => toggleChannel(c)}
            >
              {CHANNEL_LABELS[c]}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small" style={{ margin: '0.6rem 0 0' }}>
        At your local time. Choose both to be told twice.
      </p>
      <SubmitRow
        busy={busy}
        error={error}
        onSubmit={submit}
        label={editing ? 'Save changes' : 'Save reminder'}
      />
      {editing && (
        <button type="button" className="ill-link" onClick={onDone}>
          Cancel
        </button>
      )}
    </section>
  );
}
