import { athleteLocalParts, athleteLocalToUtcISO } from './time';

// Goal races (MZY-670): the pure rules. A race has no date or start time of its
// own: those live on its planned session (services/goalRaces.ts joins them in),
// so the date has exactly one home. What a race adds is the zone the start time is
// read in, and everything derived from the start instant. No DB, no clock: every
// "today" and "now" comes in as an argument.

export type RacePriority = 'A' | 'B' | 'C';
export type RaceKind = 'marathon' | 'ultra' | 'half_marathon' | 'road' | 'other';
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
    throw new Error(`goalRace: expected a YYYY-MM-DD date, received '${dateISO}'`);
  }
  return Date.parse(`${dateISO}T00:00:00Z`) / MS_PER_DAY;
}

/** Whole calendar days from `from` to `to`. Date arithmetic in UTC, so a DST change cannot shift it. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

export function addDays(dateISO: string, days: number): string {
  return new Date((dayNumber(dateISO) + days) * MS_PER_DAY).toISOString().slice(0, 10);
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
    throw new Error(`raceStartInstant: expected HH:MM, received '${t.startTime}'`);
  }
  return athleteLocalToUtcISO(`${t.date}T${t.startTime}:00`, t.timeZone);
}

/** The phase on `today` (the athlete's local date). */
export function phaseOn(today: string, t: RaceTiming, priority: RacePriority): RacePhase {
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
    return { ...m, instant, localDate: local.date, localTime: local.hms.slice(0, 5) };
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
