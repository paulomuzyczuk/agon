'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ReminderForm } from '@/components/ReminderForm';
import { PhoneNotifications } from '@/components/PhoneNotifications';
import { ReminderList } from '@/components/ReminderList';
import { rulesView, type HistoryEntry } from '@/lib/reminderView';
import { useReplica } from '@/lib/sync/useReplica';

// Reminders (MZY-649): build your own, delivered on Telegram by the bot's
// reminder loop. The rules are synced rows (so they work offline); the history of
// what was sent, skipped or failed comes from the server.

export default function RemindersPage() {
  const { tables } = useReplica();
  const rules = tables ? rulesView(tables) : [];
  const [editing, setEditing] = useState<
    ReturnType<typeof rulesView>[number] | null
  >(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);

  useEffect(() => {
    fetch('/api/reminders/history?limit=20')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { history: HistoryEntry[] } | null) =>
        setHistory(d?.history ?? null),
      )
      .catch(() => setHistory(null));
  }, [rules.length]);

  return (
    <main className="page">
      <header className="page-head">
        <Link href="/" className="back">
          ← Agon
        </Link>
        <h1>Reminders</h1>
        <p className="sub">Your own, on Telegram or on this phone</p>
      </header>

      <PhoneNotifications />

      <ReminderList
        rules={rules}
        onEdit={(r) => {
          setEditing(r);
          document.getElementById('reminder-form')?.scrollIntoView();
        }}
      />
      <ReminderForm
        key={editing?.id ?? 'new'}
        editing={editing}
        onDone={() => setEditing(null)}
      />

      <section className="card" style={{ marginTop: '1rem' }}>
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>
          What was sent
        </h2>
        {history === null && (
          <p className="muted small">History unavailable.</p>
        )}
        {history?.length === 0 && <p className="muted small">Nothing yet.</p>}
        <ul className="nt-meal-list">
          {history?.map((h) => (
            <li key={h.id} className="small">
              {new Date(h.scheduledFor).toLocaleString([], {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
              {' · '}
              {h.title} — {h.status}
              {h.detail ? ` (${h.detail})` : ''}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
