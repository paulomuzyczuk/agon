import { athleteLocalParts, athleteLocalToUtcISO } from './time';

// Goal races (MZY-670): the pure rules. A race has no date or start time of its
// own: those live on its planned session (services/goalRaces.ts joins them in),
// so the date has exactly one home. What a race adds is the zone the start time is
// read in, and everything derived from the start instant. No DB, no clock: every
// "today" and "now" comes in as an argument.

export type RacePriority = 'A' | 'B' | 'C';
export type RaceKind =
  'marathon' | 'ultra' | 'half_marathon' | 'road' | 'other';
export type RaceStatus = 'upcoming' | 'done' | 'dns';
export type RacePhase = 'build' | 'taper' | 'race_week' | 'race_day' | 'past';

/** A race's resolved timing: the local date and clock time, read in `timeZone`. */
export interface RaceTiming {
  /** YYYY-MM-DD, the race's own local calendar day. */
  date: string;
  /** HH:MM, local to `timeZone`. */
  startTime: string;
  /** IANA zone of the venue (Europe/Madrid, America/Maceio), not the athlete's. */
  timeZone: string;
}

/** A goal race as the app reads it: the race's own fields plus the date and start its planned session resolves to. */
export interface GoalRace {
  id: string;
  slug: string;
  name: string;
  kind: RaceKind;
  priority: RacePriority;
  location: string | null;
  timeZone: string;
  distanceKm: number;
  goalTimeS: number | null;
  status: RaceStatus;
  plannedSessionId: string;
  /** The race's local date, as the session resolves it. */
  date: string;
  /** Local HH:MM, or null while the session has no start time (then no instant either). */
  startTime: string | null;
  /** Absolute start (ISO, UTC), or null without a start time. */
  startInstant: string | null;
  /** The recorded run that was this race (MZY-670), once settled. */
  resultRunId: string | null;
  /** That run's moving time in seconds. */
  resultTimeS: number | null;
}

/** The race week is the 7 days before race day; race day is its own phase. */
export const RACE_WEEK_DAYS = 7;

/**
 * How many days before the race the taper starts, by priority. An A-race tapers for
 * 3 weeks, a B-race for 2, a C-race for 1. A starting point (the usual marathon and
 * ultra convention), not a prescription: it feeds the Home label, nothing else.
 */
export const TAPER_DAYS: Record<RacePriority, number> = { A: 21, B: 14, C: 7 };

/** Carbohydrate loading: g per kg on each of the three days before the start (MZY-666). */
export const LOADING_G_PER_KG = [8, 10, 10] as const;

/** Race-morning meals: hours before the start and g per kg of carbohydrate (MZY-666). */
export const RACE_MORNING_MEALS = [
  { hoursBefore: 4, carbsGPerKg: 2 },
  { hoursBefore: 2, carbsGPerKg: 1 },
  { hoursBefore: 1, carbsGPerKg: 0.5 },
] as const;

/**
 * Weigh-ins on the days after a load or a race carry about 2 kg of glycogen-bound
 * water. They are excluded for the three days after race day, on top of the loading
 * days themselves. The 3 is a choice (water is back within a few days); change it here.
 */
export const WEIGH_IN_EXCLUDED_DAYS_AFTER = 3;

const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dayNumber(dateISO: string): number {
  if (!DATE_RE.test(dateISO)) {
    throw new Error(
      `goalRace: expected a YYYY-MM-DD date, received '${dateISO}'`,
    );
  }
  return Date.parse(`${dateISO}T00:00:00Z`) / MS_PER_DAY;
}

/** Whole calendar days from `from` to `to`. Date arithmetic in UTC, so a DST change cannot shift it. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

export function addDays(dateISO: string, days: number): string {
  return new Date((dayNumber(dateISO) + days) * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** The absolute instant the race starts (ISO, UTC): 23:30 in America/Maceio is 02:30Z the next day. */
export function raceStartInstant(t: RaceTiming): string {
  if (!isValidTimeZone(t.timeZone)) {
    throw new Error(`raceStartInstant: unknown time zone '${t.timeZone}'`);
  }
  if (!/^\d{2}:\d{2}$/.test(t.startTime)) {
    throw new Error(
      `raceStartInstant: expected HH:MM, received '${t.startTime}'`,
    );
  }
  return athleteLocalToUtcISO(`${t.date}T${t.startTime}:00`, t.timeZone);
}

/** The phase on `today` (the athlete's local date). */
export function phaseOn(
  today: string,
  t: RaceTiming,
  priority: RacePriority,
): RacePhase {
  const days = daysBetween(today, t.date);
  if (days < 0) return 'past';
  if (days === 0) return 'race_day';
  if (days <= RACE_WEEK_DAYS) return 'race_week';
  if (days <= TAPER_DAYS[priority]) return 'taper';
  return 'build';
}

export interface Countdown {
  /** Calendar days from today to the race's local date. */
  daysToGo: number;
  /** Milliseconds from `now` to the start instant; negative once it has started. */
  msToStart: number;
}

/**
 * `today` is the athlete's local date, `now` the clock. Two inputs, because days are
 * counted on the calendar (the athlete's day) while the time to the gun is absolute.
 */
export function countdown(today: string, now: Date, t: RaceTiming): Countdown {
  return {
    daysToGo: daysBetween(today, t.date),
    msToStart: Date.parse(raceStartInstant(t)) - now.getTime(),
  };
}

export interface LoadingDay {
  /** The race-local date. */
  date: string;
  carbsGPerKg: number;
}

/** The three days before race day, oldest first (8, 10, 10 g/kg). The daily meals ceiling is suspended on them. */
export function loadingWindow(t: RaceTiming): LoadingDay[] {
  return LOADING_G_PER_KG.map((carbsGPerKg, i) => ({
    date: addDays(t.date, i - LOADING_G_PER_KG.length),
    carbsGPerKg,
  }));
}

export interface RaceMorningMeal {
  hoursBefore: number;
  carbsGPerKg: number;
  /** Absolute instant (ISO, UTC). */
  instant: string;
  /** Race-local date and HH:MM: a 23:30 start has its 4 h meal at 19:30 the same day. */
  localDate: string;
  localTime: string;
}

/** The 4 h, 2 h and 1 h meals before the start, in the race's own clock. */
export function raceMorningTimetable(t: RaceTiming): RaceMorningMeal[] {
  const start = Date.parse(raceStartInstant(t));
  return RACE_MORNING_MEALS.map((m) => {
    const instant = new Date(start - m.hoursBefore * MS_PER_HOUR).toISOString();
    const local = athleteLocalParts(instant, t.timeZone);
    return {
      ...m,
      instant,
      localDate: local.date,
      localTime: local.hms.slice(0, 5),
    };
  });
}

export interface DateWindow {
  from: string;
  to: string;
}

/** First loading day through the third day after the race: weigh-ins in it are not body weight. */
export function weighInExclusionWindow(t: RaceTiming): DateWindow {
  return {
    from: addDays(t.date, -LOADING_G_PER_KG.length),
    to: addDays(t.date, WEIGH_IN_EXCLUDED_DAYS_AFTER),
  };
}

export function isWeighInExcluded(date: string, races: RaceTiming[]): boolean {
  return races.some((r) => {
    const w = weighInExclusionWindow(r);
    return date >= w.from && date <= w.to;
  });
}

/** A recorded run that may be the race. */
export interface RunCandidate {
  id: string;
  startedAt: string;
  distanceKm: number;
}

/** A recorded start may be a few minutes either side of the gun; the window is generous on purpose. */
const RUN_START_BEFORE_H = 3;
const RUN_START_AFTER_H = 6;
/** A race course is rarely exact on a watch: 15 percent either way is the same race. */
const RUN_DISTANCE_TOLERANCE = 0.15;

/** The window a race's recorded run must have started in: [start - 3 h, start + 6 h], as ISO instants. */
export function raceRunWindow(startInstant: string): {
  from: string;
  to: string;
} {
  const start = Date.parse(startInstant);
  return {
    from: new Date(start - RUN_START_BEFORE_H * MS_PER_HOUR).toISOString(),
    to: new Date(start + RUN_START_AFTER_H * MS_PER_HOUR).toISOString(),
  };
}

/**
 * The run that was the race: started inside the window and within 15 percent of the
 * distance, the closest distance winning. Null when none qualifies (a DNF stays open
 * until the athlete decides). Matching on the start INSTANT, not the run's date column,
 * is what makes an overnight start in another zone find its run.
 */
export function pickRaceRun(
  race: Pick<GoalRace, 'startInstant' | 'distanceKm'>,
  runs: RunCandidate[],
): RunCandidate | null {
  if (!race.startInstant) return null;
  const { from, to } = raceRunWindow(race.startInstant);
  const lo = race.distanceKm * (1 - RUN_DISTANCE_TOLERANCE);
  const hi = race.distanceKm * (1 + RUN_DISTANCE_TOLERANCE);
  const fits = runs.filter(
    (r) =>
      r.startedAt >= from &&
      r.startedAt <= to &&
      r.distanceKm >= lo &&
      r.distanceKm <= hi,
  );
  fits.sort(
    (a, b) =>
      Math.abs(a.distanceKm - race.distanceKm) -
      Math.abs(b.distanceKm - race.distanceKm),
  );
  return fits[0] ?? null;
}
