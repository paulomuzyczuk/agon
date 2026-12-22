// Activity titles (MZY-507): the Save form pre-fills a Strava-style default
// ("Morning Run") the athlete can overwrite, and the server stores whatever
// arrives after the same trim/length normalisation.

export type NamedActivityType = 'run' | 'ride';

export const ACTIVITY_NAME_MAX = 100;

const PART_OF_DAY: ReadonlyArray<
  readonly [maxHourExclusive: number, label: string]
> = [
  [5, 'Night'],
  [12, 'Morning'],
  [14, 'Lunch'],
  [18, 'Afternoon'],
  [22, 'Evening'],
  [24, 'Night'],
];

/** The local hour (0-23) of an instant in `timeZone`. */
function localHour(ms: number, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: 'numeric',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(new Date(ms));
  return Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
}

/** "Morning Run" / "Lunch Ride" … from the local start time. */
export function defaultActivityName(
  type: NamedActivityType,
  startedAtMs: number,
  timeZone?: string,
): string {
  const hour = localHour(startedAtMs, timeZone);
  const label = PART_OF_DAY.find(([max]) => hour < max)![1];
  return `${label} ${type === 'run' ? 'Run' : 'Ride'}`;
}

/** Trimmed title, or null when blank (stored as "untitled"). */
export function normalizeActivityName(
  raw: string | null | undefined,
): string | null {
  const t = (raw ?? '').replace(/\s+/g, ' ').trim();
  return t === '' ? null : t.slice(0, ACTIVITY_NAME_MAX);
}
