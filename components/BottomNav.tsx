'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_ITEMS, navState, type NavKey } from '@/lib/nav';

// Bottom menu (design: Home · Lift · Run · Health). Icons are the Agon set
// (design_system/v.1/assets/icons: lift, run, heart-rate) and Lucide's "house",
// unmodified, at the set's 2.4 stroke, as the design system prescribes for
// anything outside its 28 icons.

const ICONS: Record<NavKey, React.ReactNode> = {
  home: (
    <>
      <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
      <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  lift: (
    <>
      <path d="M6.5 12h11" />
      <path d="M7.5 8.5v7M16.5 8.5v7M4 10.5v3M20 10.5v3" />
    </>
  ),
  run: (
    <>
      <circle cx="15.5" cy="4.8" r="2" />
      <path d="M9.5 21l3.2-5-2.7-3 1-4.6" />
      <path d="M13.5 9.2l3.6 1.6 1.4 3" />
      <path d="M13.2 16.4 16.8 20.4" />
    </>
  ),
  health: <path d="M2.5 12.5h3.2l2-5.5 3.3 11 2.4-6.5 1.6 3.5h6.5" />,
};

export function BottomNav() {
  const { visible, active } = navState(usePathname() ?? '/');
  if (!visible) return null;
  return (
    <nav className="bottom-nav" aria-label="Main">
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          className={`bn-item${item.key === active ? ' on' : ''}`}
          aria-current={item.key === active ? 'page' : undefined}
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
            {ICONS[item.key]}
          </svg>
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}
