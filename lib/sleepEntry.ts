// Manual sleep entry (MZY-652): turn "went to bed 02:00, woke 09:00 on 28 Dec"
// into the stored times and minutes. Pure; the clock that builds a local instant
// is injected, so midnight crossings and DST days are testable in any time zone.

export type LocalInstant = (
  year: number,
  month: number, // 1-12
  day: number,
  hour: number,
  minute: number,
) => Date;

/** The device's own local time, which is what the athlete means by "02:00". */
export const deviceLocal: LocalInstant = (y, mo, d, h, mi) =>
  new Date(y, mo - 1, d, h, mi, 0, 0);

export const MAX_NIGHT_MINUTES = 16 * 60;
/** A longer daytime sleep is a night (a shift worker's sleep), not a nap. */
export const MAX_NAP_MINUTES = 4 * 60;

export interface NightInput {
  /** The morning of waking, YYYY-MM-DD. */
  date: string;
  /** HH:MM. */
  bed: string;
  /** HH:MM. */
  wake: string;
  awakeMinutes?: number;
}

export interface Night {
  startAt: string;
  endAt: string;
  timeInBed: number;
  minutesAsleep: number;
  minutesAwake: number;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

function checkAwake(awake: number, inBed: number): string | null {
  return Number.isInteger(awake) && awake >= 0 && awake < inBed
    ? null
    : `Awake minutes must be a whole number from 0 to ${inBed - 1}, got ${awake}.`;
}

interface ClockLabels {
  from: string;
  to: string;
}
const NIGHT_LABELS: ClockLabels = { from: 'Bed time', to: 'Wake time' };
const NAP_LABELS: ClockLabels = { from: 'Start time', to: 'End time' };

function checkClocks(
  input: NightInput,
  l: ClockLabels = NIGHT_LABELS,
): string | null {
  if (!YMD.test(input.date))
    return `Date must be YYYY-MM-DD, got "${input.date}".`;
  if (!HHMM.test(input.bed))
    return `${l.from} must be HH:MM, got "${input.bed}".`;
  if (!HHMM.test(input.wake))
    return `${l.to} must be HH:MM, got "${input.wake}".`;
  return input.bed === input.wake
    ? `${l.from} and ${l.to.toLowerCase()} are the same.`
    : null;
}

/**
 * Bed and wake times are clock times; a bed time later than the wake time means
 * the night began the evening before. Rejects a night that is empty, longer
 * than 16 hours, or has more awake minutes than time in bed.
 */
export function computeNight(
  input: NightInput,
  at: LocalInstant = deviceLocal,
): { night: Night } | { error: string } {
  const bad = checkClocks(input);
  if (bad) return { error: bad };
  const [y, mo, d] = input.date.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const [bh, bm] = input.bed.split(':').map(Number) as [number, number];
  const [wh, wm] = input.wake.split(':').map(Number) as [number, number];
  const end = at(y, mo, d, wh, wm);
  const sameDay = at(y, mo, d, bh, bm);
  const start =
    sameDay.getTime() < end.getTime() ? sameDay : at(y, mo, d - 1, bh, bm);
  const inBed = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (inBed > MAX_NIGHT_MINUTES) {
    return {
      error: `That is ${Math.floor(inBed / 60)} h ${inBed % 60} min in bed; a night is at most 16 h.`,
    };
  }
  const awake = input.awakeMinutes ?? 0;
  const awakeError = checkAwake(awake, inBed);
  if (awakeError) return { error: awakeError };
  return {
    night: {
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      timeInBed: inBed,
      minutesAsleep: inBed - awake,
      minutesAwake: awake,
    },
  };
}

export interface NapInput {
  /** The day of the nap, YYYY-MM-DD. */
  date: string;
  /** HH:MM. */
  start: string;
  /** HH:MM, later than start on the same day. */
  end: string;
}

/**
 * A nap starts and ends on the same day, so the end must be after the start
 * (no midnight crossing: that would be a night). At most 4 hours.
 */
export function computeNap(
  input: NapInput,
  at: LocalInstant = deviceLocal,
): { night: Night } | { error: string } {
  const bad = checkClocks(
    { date: input.date, bed: input.start, wake: input.end },
    NAP_LABELS,
  );
  if (bad) return { error: bad };
  if (input.end < input.start) {
    return {
      error: `A nap ends the same day it starts; ${input.end} is before ${input.start}. Log a night instead.`,
    };
  }
  const [y, mo, d] = input.date.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const [sh, sm] = input.start.split(':').map(Number) as [number, number];
  const [eh, em] = input.end.split(':').map(Number) as [number, number];
  const start = at(y, mo, d, sh, sm);
  const end = at(y, mo, d, eh, em);
  const inBed = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (inBed > MAX_NAP_MINUTES) {
    return {
      error: `That is ${Math.floor(inBed / 60)} h ${inBed % 60} min; a nap is at most 4 h. Log a night instead.`,
    };
  }
  return {
    night: {
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      timeInBed: inBed,
      minutesAsleep: inBed,
      minutesAwake: 0,
    },
  };
}

/** "7 h 00 min" for a number of minutes. */
export function fmtHoursMin(minutes: number): string {
  const h = Math.floor(minutes / 60);
  return `${h} h ${String(Math.round(minutes - h * 60)).padStart(2, '0')} min`;
}
