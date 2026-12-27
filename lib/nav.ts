// The bottom menu (Home / Lift / Run / Health), as designed in the mock-ups.
// Pure: which tab is active for a path, and where the bar is hidden. Hidden
// where the screen needs the whole height and the athlete's attention: the
// live workout, its summary, the recorder and the login.

export type NavKey = 'home' | 'lift' | 'run' | 'health';

export interface NavItem {
  key: NavKey;
  label: string;
  href: string;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'home', label: 'Home', href: '/' },
  { key: 'lift', label: 'Lift', href: '/lift' },
  { key: 'run', label: 'Run', href: '/runs' },
  { key: 'health', label: 'Health', href: '/health' },
];

const HIDDEN_PREFIXES = ['/login', '/lift/session', '/lift/summary', '/record'];

const RUN_PREFIXES = [
  '/runs',
  '/rides',
  '/run-compliance',
  '/race-predictions',
  '/relative-effort',
  '/training-load',
];
const HEALTH_PREFIXES = ['/health', '/nutrition', '/wellness', '/body-comp'];

const under = (path: string, prefix: string): boolean =>
  path === prefix || path.startsWith(`${prefix}/`);

export interface NavState {
  visible: boolean;
  active: NavKey | null;
}

export function navState(pathname: string): NavState {
  if (HIDDEN_PREFIXES.some((p) => under(pathname, p)))
    return { visible: false, active: null };
  let active: NavKey | null = null;
  if (pathname === '/') active = 'home';
  else if (under(pathname, '/lift')) active = 'lift';
  else if (RUN_PREFIXES.some((p) => under(pathname, p))) active = 'run';
  else if (HEALTH_PREFIXES.some((p) => under(pathname, p))) active = 'health';
  return { visible: true, active };
}
