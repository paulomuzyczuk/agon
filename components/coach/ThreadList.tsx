'use client';

import type { CoachThread } from '@/lib/coach';

// Past conversations (MZY-661), newest first, with delete. Opens over the chat.

export function ThreadList({
  threads,
  currentId,
  onOpen,
  onDelete,
  onClose,
}: {
  threads: CoachThread[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="coach-threads" role="dialog" aria-label="Threads">
      <div className="coach-threads-head">
        <span className="eyebrow">Threads</span>
        <button type="button" className="coach-link" onClick={onClose}>
          Close
        </button>
      </div>
      {threads.length === 0 && (
        <p className="coach-note">No conversations yet.</p>
      )}
      <ul>
        {threads.map((t) => (
          <li key={t.id} className={t.id === currentId ? 'on' : ''}>
            <button
              type="button"
              className="coach-thread"
              onClick={() => onOpen(t.id)}
            >
              <span>{t.title}</span>
              <span className="coach-note">
                {new Date(t.updatedAt).toLocaleDateString()}
              </span>
            </button>
            <button
              type="button"
              className="coach-link danger"
              aria-label={`Delete thread ${t.title}`}
              onClick={() => onDelete(t.id)}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
