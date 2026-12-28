'use client';

import { useState } from 'react';
import { computeNight, fmtHoursMin } from '@/lib/sleepEntry';
import { submitRows } from '@/lib/sync/client';
import { deleteRows, manualSleepRows } from '@/lib/sync/entryRows';
import { live } from '@/lib/sync/replicaState';
import { useReplica } from '@/lib/sync/useReplica';
import { SubmitRow, todayISO } from './generalHealthForm';

// Log a night by hand (MZY-652): when the device feed has not delivered it, or
// the athlete wants to correct it. Written through the outbox like every other
// entry, so it works offline. A date holds one manual night: entering the same
// date again updates it. A night the feed has delivered wins over a manual one
// (public.sleep_sessions_effective), so a manual entry never doubles the hours.

interface ManualNight {
  id: string;
  date: string;
  minutes: number | null;
}

function manualNights(
  tables: ReturnType<typeof useReplica>['tables'],
): ManualNight[] {
  if (!tables) return [];
  return live(tables, 'sleep_sessions')
    .filter((r) => r.source === 'manual')
    .map((r) => ({
      id: String(r.id),
      date: String(r.date),
      minutes: r.minutes_asleep == null ? null : Number(r.minutes_asleep),
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 7);
}

export function SleepEntryForm({ onSaved }: { onSaved?: () => void }) {
  const { tables } = useReplica();
  const nights = manualNights(tables);
  const [date, setDate] = useState(todayISO());
  const [bed, setBed] = useState('23:00');
  const [wake, setWake] = useState('07:00');
  const [awake, setAwake] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const awakeMinutes = awake === '' ? 0 : Number(awake);
  const computed = computeNight({ date, bed, wake, awakeMinutes });
  const existing = nights.find((n) => n.date === date) ?? null;

  async function submit() {
    if ('error' in computed) return setError(computed.error);
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const result = await submitRows({
        label: `Sleep: ${date}`,
        rows: manualSleepRows(
          {
            date,
            night: computed.night,
            notes: notes || undefined,
            existingId: existing?.id ?? null,
          },
          () => crypto.randomUUID(),
        ),
      });
      if (result.state === 'rejected') throw new Error(result.error);
      setSaved(`${fmtHoursMin(computed.night.minutesAsleep)} saved for ${date}.`);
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
    <section id="log-sleep" className="card hc-form" style={{ marginTop: '1rem' }}>
      <h2 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>Log a night</h2>
      <p className="muted small" style={{ margin: 0 }}>
        For a night the device did not record. If the device has this night too,
        its own figures are used instead.
      </p>
      <div className="hc-row">
        <div className="hc-field">
          <label>Woke up on</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="hc-field">
          <label>Bed time</label>
          <input type="time" value={bed} onChange={(e) => setBed(e.target.value)} />
        </div>
        <div className="hc-field">
          <label>Wake time</label>
          <input type="time" value={wake} onChange={(e) => setWake(e.target.value)} />
        </div>
      </div>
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
      <div className="hc-field">
        <label>Notes (optional)</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <p className="small" data-testid="sleep-preview" style={{ margin: '0.6rem 0 0' }}>
        {'night' in computed
          ? `Asleep ${fmtHoursMin(computed.night.minutesAsleep)}, ${fmtHoursMin(computed.night.timeInBed)} in bed.${existing ? ' This replaces the night you logged for that date.' : ''}`
          : computed.error}
      </p>
      <SubmitRow
        busy={busy}
        error={error}
        onSubmit={submit}
        label={existing ? 'Update night' : 'Save night'}
      />
      {saved && <p className="small" style={{ color: 'var(--sage-hi)' }}>{saved}</p>}
      {nights.length > 0 && (
        <>
          <h3 className="ill-sub">Logged by hand</h3>
          <ul className="nt-meal-list">
            {nights.map((n) => (
              <li key={n.id} className="small">
                {n.date}
                {n.minutes != null ? `, ${fmtHoursMin(n.minutes)}` : ''}{' '}
                <button type="button" className="ill-link" style={{ padding: 0 }} onClick={() => remove(n.id)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
