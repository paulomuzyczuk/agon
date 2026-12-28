'use client';

import { useState } from 'react';
import {
  ILLNESS_KIND_LABELS,
  illnessDayCount,
  illnessLengthDays,
  type IllnessStatus,
  type IllnessSummary,
} from '@/lib/illness';
import { submitRows } from '@/lib/sync/client';
import { illnessUpdateRows } from '@/lib/sync/entryRows';
import { SubmitRow, todayISO } from './generalHealthForm';

// Illnesses on the Health page (MZY-647): the active ones on top with the day
// count since onset, then the history. Follows the injury cards' look.

/** "Fever up to 38.5 °C · sore throat, cough" — only the parts that exist. */
export function illnessDetail(i: IllnessSummary): string {
  const parts = [
    i.feverCMax != null ? `Fever up to ${i.feverCMax.toFixed(1)} °C` : null,
    i.symptoms.length ? i.symptoms.join(', ') : null,
    i.tested !== 'none'
      ? `${i.tested} test${i.testType ? ` (${i.testType})` : ''}`
      : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

export function IllnessSection({
  active,
  past,
  onChanged,
}: {
  active: IllnessSummary[];
  past: IllnessSummary[];
  onChanged: () => void;
}) {
  const today = todayISO();
  return (
    <section className="card" style={{ marginTop: '1rem' }}>
      <h2 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>Illnesses</h2>
      {active.length === 0 && <p className="muted small">None active.</p>}
      {active.map((i) => (
        <ActiveIllness key={i.id} i={i} today={today} onChanged={onChanged} />
      ))}
      {past.length > 0 && (
        <>
          <h3 className="ill-sub">History</h3>
          <ul className="nt-meal-list">
            {past.map((i) => (
              <li key={i.id} className="small">
                {ILLNESS_KIND_LABELS[i.kind]}, {i.onsetDate}
                {i.resolvedDate ? ` to ${i.resolvedDate}` : ''} (
                {illnessLengthDays(i)} days
                {i.severity != null ? `, worst ${i.severity}/10` : ''})
                {illnessDetail(i) ? ` — ${illnessDetail(i)}` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ActiveIllness({
  i,
  today,
  onChanged,
}: {
  i: IllnessSummary;
  today: string;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ill-card">
      <div className="ill-head">
        <span className="ill-dot" aria-hidden />
        <strong>{ILLNESS_KIND_LABELS[i.kind]}</strong>
        <span className="ill-day">Day {illnessDayCount(i.onsetDate, today)}</span>
      </div>
      <p className="small muted ill-line">
        {i.status}, since {i.onsetDate}
        {i.severity != null ? `, worst ${i.severity}/10` : ''}
      </p>
      {illnessDetail(i) && <p className="small ill-line">{illnessDetail(i)}</p>}
      {i.notes && <p className="small muted ill-line">{i.notes}</p>}
      {open ? (
        <UpdateForm
          i={i}
          onDone={() => {
            setOpen(false);
            onChanged();
          }}
        />
      ) : (
        <button type="button" className="ill-link" onClick={() => setOpen(true)}>
          Add update
        </button>
      )}
    </div>
  );
}

function UpdateForm({
  i,
  onDone,
}: {
  i: IllnessSummary;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<IllnessStatus>(
    i.status === 'active' ? 'improving' : 'resolved',
  );
  const [severity, setSeverity] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const sev = severity ? Number(severity) : undefined;
    if (sev != null && (Number.isNaN(sev) || sev < 1 || sev > 10)) {
      return setError('Severity must be between 1 and 10.');
    }
    setBusy(true);
    setError(null);
    try {
      const result = await submitRows({
        label: `Illness update: ${ILLNESS_KIND_LABELS[i.kind]}`,
        rows: illnessUpdateRows(
          {
            illnessId: i.id,
            date: todayISO(),
            severity: sev,
            status,
            notes: notes || undefined,
            currentSeverity: i.severity,
          },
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
    <div>
      <div className="hc-row">
        <div className="hc-field">
          <label>Status today</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as IllnessStatus)}
          >
            <option value="active">Still active</option>
            <option value="improving">Improving</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>
        <div className="hc-field" style={{ flex: 0.6 }}>
          <label>Severity (1-10)</label>
          <input
            type="number"
            min="1"
            max="10"
            inputMode="numeric"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
          />
        </div>
      </div>
      <div className="hc-field">
        <label>Notes (optional)</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <SubmitRow busy={busy} error={error} onSubmit={submit} label="Save update" />
    </div>
  );
}
