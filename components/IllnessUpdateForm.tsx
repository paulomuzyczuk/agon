'use client';

import { useState } from 'react';
import {
  ILLNESS_KIND_LABELS,
  checkUpdateInput,
  type IllnessStatus,
  type IllnessSummary,
} from '@/lib/illness';
import { submitRows } from '@/lib/sync/client';
import { illnessUpdateRows } from '@/lib/sync/entryRows';
import { SubmitRow, todayISO } from './generalHealthForm';

// The "Add update" form on an active illness (MZY-647, date and cancel: MZY-650).
// The date defaults to today but can be set to a past day, so an illness that
// ended earlier is resolved on its real day.

export function IllnessUpdateForm({
  i,
  onDone,
  onCancel,
}: {
  i: IllnessSummary;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(todayISO());
  const [status, setStatus] = useState<IllnessStatus>(
    i.status === 'active' ? 'improving' : 'resolved',
  );
  const [severity, setSeverity] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const checked = checkUpdateInput(severity, date, i.onsetDate);
    if (checked.error) return setError(checked.error);
    const sev = checked.severity;
    setBusy(true);
    setError(null);
    try {
      const result = await submitRows({
        label: `Illness update: ${ILLNESS_KIND_LABELS[i.kind]}`,
        rows: illnessUpdateRows(
          {
            illnessId: i.id,
            date,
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
          <label>Date</label>
          <input
            type="date"
            value={date}
            min={i.onsetDate}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="hc-field">
          <label>Status</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as IllnessStatus)}
          >
            <option value="active">Still active</option>
            <option value="improving">Improving</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>
      </div>
      <div className="hc-row">
        <div className="hc-field" style={{ flex: 0.5 }}>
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
      <SubmitRow
        busy={busy}
        error={error}
        onSubmit={submit}
        label="Save update"
      />
      <button type="button" className="ill-link" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
