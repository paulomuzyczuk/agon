'use client';

import {
  CHANNEL_LABELS,
  describeSchedule,
  type ReminderRule,
} from '@/lib/reminders';
import { submitRows } from '@/lib/sync/client';
import { deleteRows, reminderEnabledRows } from '@/lib/sync/entryRows';

// The reminders already built: pause or resume, edit, delete (MZY-649).

export function ReminderList({
  rules,
  onEdit,
}: {
  rules: ReminderRule[];
  onEdit: (r: ReminderRule) => void;
}) {
  const toggle = (r: ReminderRule) =>
    submitRows({
      label: `Reminder ${r.enabled ? 'paused' : 'resumed'}: ${r.title}`,
      rows: reminderEnabledRows(r.id, !r.enabled),
    });
  const remove = (r: ReminderRule) =>
    submitRows({
      label: `Reminder deleted: ${r.title}`,
      rows: deleteRows('notification_rules', r.id, new Date().toISOString()),
    });

  return (
    <section className="card" style={{ marginTop: '1rem' }}>
      <h2 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>
        Your reminders
      </h2>
      {rules.length === 0 && (
        <p className="muted small">None yet. Build one below.</p>
      )}
      {rules.map((r) => (
        <div key={r.id} className="ill-card" data-testid="reminder">
          <div className="ill-head">
            <span
              className={`note-dot${r.enabled ? '' : ' off'}`}
              aria-hidden
            />
            <strong>{r.title}</strong>
            {!r.enabled && <span className="muted small"> (paused)</span>}
          </div>
          <p className="small muted ill-line">
            {describeSchedule(r)} ·{' '}
            {r.channels.map((c) => CHANNEL_LABELS[c]).join(' + ')}
          </p>
          {r.message && <p className="small ill-line">{r.message}</p>}
          <div style={{ display: 'flex', gap: '1rem' }}>
            <button
              type="button"
              className="ill-link"
              onClick={() => toggle(r)}
            >
              {r.enabled ? 'Pause' : 'Resume'}
            </button>
            <button
              type="button"
              className="ill-link"
              onClick={() => onEdit(r)}
            >
              Edit
            </button>
            <button
              type="button"
              className="ill-link"
              onClick={() => remove(r)}
            >
              Delete
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
