'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { subscribeOutbox } from '@/lib/outbox';
import { groupEntries } from '@/lib/outboxQueue';
import {
  CATEGORIES,
  categoryHref,
  navState,
  rememberSub,
  type CategoryKey,
} from '@/lib/nav';
import { syncDot, type SyncDot } from '@/lib/syncDot';

// Bottom menu: five categories (Home · Sports · Body · Insights · Coach); inside a
// category a chip row above the bar lists its sub-categories. A tap on a
// category opens the sub-category last used there. A dot on Home says
// something is waiting to sync (accent) or was rejected (clay red) — the full
// line is in the sync footer at the end of each page. Icons are the Agon set
// (run, heart-rate, trend) and Lucide's "house" and "message-circle", unmodified, at the set's 2.4
// stroke, as the design system prescribes for anything outside its 28 icons.

const ICONS: Record<CategoryKey, React.ReactNode> = {
  home: (
    <>
      <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
      <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  sports: (
    <>
      <circle cx="15.5" cy="4.8" r="2" />
      <path d="M9.5 21l3.2-5-2.7-3 1-4.6" />
      <path d="M13.5 9.2l3.6 1.6 1.4 3" />
      <path d="M13.2 16.4 16.8 20.4" />
    </>
  ),
  body: <path d="M2.5 12.5h3.2l2-5.5 3.3 11 2.4-6.5 1.6 3.5h6.5" />,
  insights: (
    <>
      <path d="M3.4 16.6 9 10.6l3.8 3.4 7.2-8" />
      <path d="M15.4 6h4.6v4.6" />
    </>
  ),
  // Lucide "message-circle", unmodified, like the house.
  coach: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
};

const STORAGE_KEY = 'agon.nav.last';

function loadLast(): Record<string, string> {
  try {
    const v = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as Record<string, string>) : {};
  } catch {
    return {}; // storage blocked or corrupt: fall back to the defaults
  }
}

function useSyncDot(): SyncDot {
  const [dot, setDot] = useState<SyncDot>(null);
  useEffect(
    () =>
      subscribeOutbox((snap) => setDot(syncDot(groupEntries(snap.entries)))),
    [],
  );
  return dot;
}

export function BottomNav() {
  const state = navState(usePathname() ?? '/');
  const [last, setLast] = useState<Record<string, string>>({});
  const dot = useSyncDot();
  const category = CATEGORIES.find((c) => c.key === state.category);
  const showSubs = state.visible && !!category && category.subs.length > 0;

  useEffect(() => setLast(loadLast()), []);
  useEffect(() => {
    setLast((prev) => {
      const next = rememberSub(prev, state);
      if (next !== prev) {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // not remembering is harmless
        }
      }
      return next;
    });
  }, [state.category, state.sub]); // eslint-disable-line react-hooks/exhaustive-deps
  // The page leaves room for the chip row only while it is shown.
  useEffect(() => {
    document.body.dataset.subnav = showSubs ? '1' : '0';
  }, [showSubs]);

  if (!state.visible) return null;
  return (
    <div className="bottom-nav">
      {showSubs && category && (
        <nav className="sub-nav" aria-label={category.label}>
          {category.subs.map((s) => (
            <Link
              key={s.key}
              href={s.href}
              className={`sn-chip${s.key === state.sub ? ' on' : ''}`}
              aria-current={s.key === state.sub ? 'page' : undefined}
            >
              {s.label}
            </Link>
          ))}
        </nav>
      )}
      <nav className="bn-tabs" aria-label="Main">
        {CATEGORIES.map((c) => (
          <Link
            key={c.key}
            href={categoryHref(c, last[c.key] ?? null)}
            className={`bn-item${c.key === state.category ? ' on' : ''}`}
            aria-current={c.key === state.category ? 'page' : undefined}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {ICONS[c.key]}
            </svg>
            <span>{c.label}</span>
            {c.key === 'home' && dot && (
              <span
                className={`bn-dot ${dot}`}
                role="img"
                aria-label={
                  dot === 'failed'
                    ? 'A change failed to sync'
                    : 'Changes waiting to sync'
                }
              />
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
}
