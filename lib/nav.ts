// The bottom menu: five categories; four have sub-categories shown as a chip
// row above the tab bar (Home · Sports · Body · Insights · Coach). Coach is a
// single screen with no chips: its threads live inside the page. Pure: which category
// and sub-category a path belongs to, where the bar is hidden, and where a tap
// on a category goes (the sub-category last used there, else its first).
// Hidden where the screen needs the whole height and the athlete's attention:
// the live workout, its summary, the recorder and the login.

export type CategoryKey = 'home' | 'sports' | 'body' | 'insights' | 'coach';

export interface SubItem {
  key: string;
  label: string;
  href: string;
}

export interface Category {
  key: CategoryKey;
  label: string;
  /** Where a first tap goes. */
  href: string;
  subs: SubItem[];
}

export const CATEGORIES: Category[] = [
  { key: 'home', label: 'Home', href: '/', subs: [] },
  {
    key: 'sports',
    label: 'Sports',
    href: '/lift',
    subs: [
      { key: 'lift', label: 'Lift', href: '/lift' },
      { key: 'run', label: 'Run', href: '/runs' },
      { key: 'ride', label: 'Ride', href: '/rides' },
      { key: 'record', label: 'Record', href: '/record' },
      { key: 'gear', label: 'Gear', href: '/gear' },
    ],
  },
  {
    key: 'body',
    label: 'Body',
    href: '/health',
    subs: [
      { key: 'health', label: 'Health', href: '/health' },
      { key: 'nutrition', label: 'Nutrition', href: '/nutrition' },
      { key: 'wellness', label: 'Wellness', href: '/wellness' },
      { key: 'body-comp', label: 'Body comp', href: '/body-comp' },
      { key: 'reminders', label: 'Reminders', href: '/reminders' },
    ],
  },
  {
    key: 'insights',
    label: 'Insights',
    href: '/training-load',
    subs: [
      { key: 'training-load', label: 'Training load', href: '/training-load' },
      {
        key: 'race-predictions',
        label: 'Race predictions',
        href: '/race-predictions',
      },
      {
        key: 'relative-effort',
        label: 'Relative effort',
        href: '/relative-effort',
      },
      {
        key: 'run-compliance',
        label: 'Run compliance',
        href: '/run-compliance',
      },
    ],
  },
  { key: 'coach', label: 'Coach', href: '/coach', subs: [] },
];

const HIDDEN_PREFIXES = ['/login', '/lift/session', '/lift/summary', '/record'];

const under = (path: string, prefix: string): boolean =>
  path === prefix || path.startsWith(`${prefix}/`);

export interface NavState {
  visible: boolean;
  category: CategoryKey | null;
  sub: string | null;
}

export function navState(pathname: string): NavState {
  if (HIDDEN_PREFIXES.some((p) => under(pathname, p)))
    return { visible: false, category: null, sub: null };
  if (pathname === '/') return { visible: true, category: 'home', sub: null };
  for (const c of CATEGORIES) {
    const sub = c.subs.find((s) => under(pathname, s.href));
    if (sub) return { visible: true, category: c.key, sub: sub.key };
  }
  // A category that is one screen (Coach) owns its own path.
  const single = CATEGORIES.find(
    (c) => c.key !== 'home' && c.subs.length === 0 && under(pathname, c.href),
  );
  if (single) return { visible: true, category: single.key, sub: null };
  return { visible: true, category: null, sub: null };
}

/** Where a tap on a category goes: the sub-category last used there, if it still exists, else the default. */
export function categoryHref(c: Category, lastSub: string | null): string {
  return c.subs.find((s) => s.key === lastSub)?.href ?? c.href;
}

/** Remember the sub-category just visited (returns the same object when nothing changes). */
export function rememberSub(
  last: Record<string, string>,
  state: NavState,
): Record<string, string> {
  if (!state.category || !state.sub || last[state.category] === state.sub)
    return last;
  return { ...last, [state.category]: state.sub };
}
