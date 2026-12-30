'use client';

import { useState } from 'react';
import { computeNap, computeNight, fmtHoursMin } from '@/lib/sleepEntry';
import { submitRows } from '@/lib/sync/client';
import { deleteRows, manualSleepRows } from '@/lib/sync/entryRows';
import { live } from '@/lib/sync/replicaState';
import { useReplica } from '@/lib/sync/useReplica';
import { SubmitRow, todayISO } from './generalHealthForm';

// Log a night or a nap by hand (MZY-652, MZY-653): when the device feed has not
// delivered it, or the athlete wants to correct it. Written through the outbox
// like every other entry, so it works offline. A date holds one manual night:
// entering the same date again updates it; naps are separate rows, as many as
// the day had. A session the device feed also recorded (overlapping in time)
// wins over the manual one (public.sleep_sessions_effective), so hours are
// never doubled.

type Kind = 'night' | 'nap';

interface ManualSession {
  id: string;
  date: string;
  minutes: number | null;
  nap: boolean;
}

const COPY: Record<
  Kind,
  { title: string; date: string; from: string; to: string; save: string }
> = {
  night: {
    title: 'Log a night',
    date: 'Woke up on',
    from: 'Bed time',
    to: 'Wake time',
    save: 'Save night',
  },
  nap: {
    title: 'Log a nap',
    date: 'Day of the nap',
    from: 'Start time',
    to: 'End time',
    save: 'Save nap',
  },
};

// Sensible starting times for each kind; the athlete edits them anyway.
const DEFAULT_TIMES: Record<Kind, [string, string]> = {
  night: ['23:00', '07:00'],
  nap: ['14:00', '14:30'],
};

function manualSessions(
  tables: ReturnType<typeof useReplica>['tables'],
): ManualSession[] {
  if (!tables) return [];
  return live(tables, 'sleep_sessions')
    .filter((r) => r.source === 'manual')
    .map((r) => ({
      id: String(r.id),
      date: String(r.date),
      minutes: r.minutes_asleep == null ? null : Number(r.minutes_asleep),
      nap: r.is_main_sleep === false,
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 10);
}

function KindChips({
  kind,
  onPick,
}: {
  kind: Kind;
  onPick: (k: Kind) => void;
}) {
  return (
    <div className="ill-chips" role="group" aria-label="Kind of sleep">
      {(['night', 'nap'] as const).map((k) => (
        <button
          key={k}
          type="button"
          className={`ill-chip${kind === k ? ' on' : ''}`}
          aria-pressed={kind === k}
          onClick={() => onPick(k)}
        >
          {k === 'night' ? 'Night' : 'Nap'}
        </button>
      ))}
    </div>
  );
}

function previewText(
  kind: Kind,
  computed: ReturnType<typeof computeNight>,
  replaces: boolean,
): string {
  if ('error' in computed) return computed.error;
  const { minutesAsleep, timeInBed } = computed.night;
  if (kind === 'nap') return `Nap of ${fmtHoursMin(minutesAsleep)}.`;
  const base = `Asleep ${fmtHoursMin(minutesAsleep)}, ${fmtHoursMin(timeInBed)} in bed.`;
  return replaces
    ? `${base} This replaces the night you logged for that date.`
    : base;
}

function LoggedList({
  items,
  onDelete,
}: {
  items: ManualSession[];
  onDelete: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <>
      <h3 className="ill-sub">Logged by hand</h3>
      <ul className="nt-meal-list">
        {items.map((n) => (
          <li key={n.id} className="small">
            {n.date}, {n.nap ? 'nap' : 'night'}
            {n.minutes != null ? `, ${fmtHoursMin(n.minutes)}` : ''}{' '}
            <button
              type="button"
              className="ill-link"
              style={{ padding: 0 }}
              onClick={() => onDelete(n.id)}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function SleepEntryForm({ onSaved }: { onSaved?: () => void }) {
  const { tables } = useReplica();
  const logged = manualSessions(tables);
  const [kind, setKind] = useState<Kind>('night');
  const [date, setDate] = useState(todayISO());
  const [from, setFrom] = useState(DEFAULT_TIMES.night[0]);
  const [to, setTo] = useState(DEFAULT_TIMES.night[1]);
  const [awake, setAwake] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const copy = COPY[kind];
  const computed =
    kind === 'nap'
      ? computeNap({ date, start: from, end: to })
      : computeNight({
          date,
          bed: from,
          wake: to,
          awakeMinutes: awake === '' ? 0 : Number(awake),
        });
  const existing =
    kind === 'night'
      ? (logged.find((n) => n.date === date && !n.nap) ?? null)
      : null;

  function pick(next: Kind) {
    setKind(next);
    [setFrom, setTo].forEach((set, i) => set(DEFAULT_TIMES[next][i]!));
    setError(null);
    setSaved(null);
  }

  async function submit() {
    if ('error' in computed) return setError(computed.error);
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const result = await submitRows({
        label: `${kind === 'nap' ? 'Nap' : 'Sleep'}: ${date}`,
        rows: manualSleepRows(
          {
            date,
            night: computed.night,
            notes: notes || undefined,
            existingId: existing?.id ?? null,
            kind,
          },
          () => crypto.randomUUID(),
        ),
      });
      if (result.state === 'rejected') throw new Error(result.error);
      setSaved(
        `${fmtHoursMin(computed.night.minutesAsleep)} saved for ${date}.`,
      );
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'save failed');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    await submitRows({
      label: 'Sleep: delete',
      rows: deleteRows('sleep_sessions', id, new Date().toISOString()),
    });
    onSaved?.();
  }

  return (
    <section
      id="log-sleep"
      className="card hc-form"
      style={{ marginTop: '1rem' }}
    >
      <h2 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>
        {copy.title}
      </h2>
      <KindChips kind={kind} onPick={pick} />
      <p className="muted small" style={{ margin: '0.5rem 0 0' }}>
        For sleep the device did not record. If the device recorded the same
        sleep, its own figures are used instead.
      </p>
      <div className="hc-field">
        <label>{copy.date}</label>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="hc-row">
        <div className="hc-field">
          <label>{copy.from}</label>
          <input
            type="time"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="hc-field">
          <label>{copy.to}</label>
          <input
            type="time"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </div>
      {kind === 'night' && (
        <div className="hc-row">
          <div className="hc-field" style={{ flex: 0.6 }}>
            <label>Awake in bed (min, optional)</label>
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={awake}
              onChange={(e) => setAwake(e.target.value)}
            />
          </div>
        </div>
      )}
      <div className="hc-field">
        <label>Notes (optional)</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <p
        className="small"
        data-testid="sleep-preview"
        style={{ margin: '0.6rem 0 0' }}
      >
        {previewText(kind, computed, existing != null)}
      </p>
      <SubmitRow
        busy={busy}
        error={error}
        onSubmit={submit}
        label={existing ? 'Update night' : copy.save}
      />
      {saved && (
        <p className="small" style={{ color: 'var(--sage-hi)' }}>
          {saved}
        </p>
      )}
      <LoggedList items={logged} onDelete={remove} />
    </section>
  );
}
