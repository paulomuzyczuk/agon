'use client';

import { useState } from 'react';
import {
  COMMON_SYMPTOMS,
  ILLNESS_KINDS,
  ILLNESS_KIND_LABELS,
  type IllnessKind,
  type IllnessTested,
} from '@/lib/illness';
import { postLog, SubmitRow, todayISO } from './generalHealthForm';

// The "Illness" entry of the general-health log form (MZY-647): kind, onset,
// severity, symptoms and fever. Saved through the device outbox like every
// other entry (postLog), so it works offline.

function parseOptional(
  raw: string,
  min: number,
  max: number,
  label: string,
): { value?: number; error?: string } {
  if (!raw) return {};
  const n = Number(raw);
  if (Number.isNaN(n) || n < min || n > max) {
    return { error: `${label} must be between ${min} and ${max}.` };
  }
  return { value: n };
}

export function IllnessForm({ onCreated }: { onCreated: () => void }) {
  const [kind, setKind] = useState<IllnessKind>('cold');
  const [onsetDate, setOnsetDate] = useState(todayISO());
  const [severity, setSeverity] = useState('');
  const [fever, setFever] = useState('');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [tested, setTested] = useState<IllnessTested>('none');
  const [testType, setTestType] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (s: string) =>
    setSymptoms((cur) =>
      cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s],
    );

  async function submit() {
    const sev = parseOptional(severity, 1, 10, 'Severity');
    const fev = parseOptional(fever, 34, 43, 'Fever');
    const problem = sev.error ?? fev.error;
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await postLog({
        mode: 'illness',
        onsetDate,
        kind,
        severity: sev.value,
        feverCMax: fev.value,
        symptoms,
        tested,
        testType: testType || undefined,
        notes: notes || undefined,
      });
      setSeverity('');
      setFever('');
      setSymptoms([]);
      setTested('none');
      setTestType('');
      setNotes('');
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'save failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="hc-field">
        <label>Kind</label>
        <div className="ill-chips" role="group" aria-label="Kind of illness">
          {ILLNESS_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={`ill-chip${kind === k ? ' on' : ''}`}
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
            >
              {ILLNESS_KIND_LABELS[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="hc-row">
        <div className="hc-field">
          <label>Onset date</label>
          <input
            type="date"
            value={onsetDate}
            onChange={(e) => setOnsetDate(e.target.value)}
          />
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
        <div className="hc-field" style={{ flex: 0.6 }}>
          <label>Fever max (°C)</label>
          <input
            type="number"
            min="34"
            max="43"
            step="0.1"
            inputMode="decimal"
            value={fever}
            onChange={(e) => setFever(e.target.value)}
          />
        </div>
      </div>
      <div className="hc-field">
        <label>Symptoms</label>
        <div className="ill-chips" role="group" aria-label="Symptoms">
          {COMMON_SYMPTOMS.map((s) => (
            <button
              key={s}
              type="button"
              className={`ill-chip${symptoms.includes(s) ? ' on' : ''}`}
              aria-pressed={symptoms.includes(s)}
              onClick={() => toggle(s)}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="hc-row">
        <div className="hc-field">
          <label>Test</label>
          <select
            value={tested}
            onChange={(e) => setTested(e.target.value as IllnessTested)}
          >
            <option value="none">No test</option>
            <option value="negative">Negative</option>
            <option value="positive">Positive</option>
          </select>
        </div>
        {tested !== 'none' && (
          <div className="hc-field">
            <label>Test type</label>
            <input
              placeholder="e.g. antigen"
              value={testType}
              onChange={(e) => setTestType(e.target.value)}
            />
          </div>
        )}
      </div>
      <div className="hc-field">
        <label>Notes (optional)</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <SubmitRow busy={busy} error={error} onSubmit={submit} />
    </div>
  );
}
