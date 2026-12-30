// Reminders the athlete builds (MZY-649): the schedule maths and the text, pure.
// The server loop (services/reminders.ts) and, later, the phone (MZY-654) share
// this one module, so "when does a rule fire" is decided in exactly one place.
// Times are the athlete's local wall clock in a given IANA zone and follow
// daylight saving; nothing here reads the system clock or zone.

export type SkipRule = 'none' | 'sleep_logged' | 'weight_logged';
export type Channel = 'telegram' | 'device';

export const CHANNEL_LABELS: Record<Channel, string> = {
  telegram: 'Telegram',
  device: 'This phone (Agon app)',
};

export interface ReminderRule {
  id: string;
  title: string;
  message: string | null;
  /** 0 = Sunday to 6 = Saturday; empty = every day. Ignored when onceDate is set. */
  daysOfWeek: number[];
  onceDate: string | null;
  /** HH:MM (a database TIME comes back as HH:MM:SS; normalise with clock()). */
  timeOfDay: string;
  skipIf: SkipRule;
  link: string | null;
  /** Where it is delivered: the bot's Telegram message, a notification on the phone, or both. */
  channels: Channel[];
  enabled: boolean;
}

export interface Occurrence {
  /** The local date it belongs to, YYYY-MM-DD. */
  localDate: string;
  scheduledFor: Date;
}

/** HH:MM from HH:MM or HH:MM:SS. */
export const clock = (t: string): string => t.slice(0, 5);

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_LABELS = WEEKDAYS;

/** Day of week (0 = Sunday) of a YYYY-MM-DD date. */
export function weekdayOf(dateISO: string): number {
  return new Date(`${dateISO}T12:00:00Z`).getUTCDay();
}

function shiftDate(dateISO: string, days: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Offset of `tz` from UTC at an instant, in ms (positive east of Greenwich). */
function offsetMs(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(
    n('year'),
    n('month') - 1,
    n('day'),
    n('hour'),
    n('minute'),
    n('second'),
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The athlete's local calendar date at an instant. */
export function localDateOf(at: Date, tz: string): string {
  return new Date(at.getTime() + offsetMs(at, tz)).toISOString().slice(0, 10);
}

/**
 * The instant a local date and clock time is, in `tz`. A time that does not
 * exist (the hour skipped when the clocks go forward) lands just after the gap;
 * a time that happens twice (clocks go back) is the first one.
 */
export function zonedInstant(dateISO: string, hhmm: string, tz: string): Date {
  const [y, mo, d] = dateISO.split('-').map(Number) as [number, number, number];
  const [h, mi] = hhmm.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // The zone's offset a day before and a day after bracket any clock change on
  // this date; try both and keep the earliest instant that reads back as `wall`.
  const candidates = [
    ...new Set([
      offsetMs(new Date(wall - DAY_MS), tz),
      offsetMs(new Date(wall + DAY_MS), tz),
    ]),
  ].map((offset) => wall - offset);
  const exact = candidates
    .filter((c) => c + offsetMs(new Date(c), tz) === wall)
    .sort((a, b) => a - b);
  // No exact reading means the time falls in the skipped hour: the later
  // candidate is just after the gap.
  return new Date(exact[0] ?? Math.max(...candidates));
}

/** Does the rule fire on this local date? */
export function firesOn(rule: ReminderRule, dateISO: string): boolean {
  if (!rule.enabled) return false;
  if (rule.onceDate) return rule.onceDate === dateISO;
  return (
    rule.daysOfWeek.length === 0 || rule.daysOfWeek.includes(weekdayOf(dateISO))
  );
}

/**
 * Occurrences due now: scheduled at or before `now`, and no longer ago than
 * `graceMinutes`. A bot that was down for longer than the grace misses the
 * reminder rather than sending it hours late. Looks at today and yesterday so a
 * late-evening rule is still caught just after midnight.
 */
export function dueOccurrences(
  rule: ReminderRule,
  now: Date,
  tz: string,
  graceMinutes = 30,
): Occurrence[] {
  const today = localDateOf(now, tz);
  return [shiftDate(today, -1), today]
    .filter((d) => firesOn(rule, d))
    .map((localDate) => ({
      localDate,
      scheduledFor: zonedInstant(localDate, clock(rule.timeOfDay), tz),
    }))
    .filter((o) => {
      const age = now.getTime() - o.scheduledFor.getTime();
      return age >= 0 && age <= graceMinutes * 60_000;
    });
}

/** The Telegram text: the title, the message, and a link when the app's address is known. */
export function reminderText(
  rule: ReminderRule,
  appUrl?: string | null,
): string {
  const lines = [rule.title.trim()];
  if (rule.message?.trim()) lines.push(rule.message.trim());
  if (rule.link && appUrl)
    lines.push(`${appUrl.replace(/\/+$/, '')}${rule.link}`);
  return lines.join('\n');
}

/** "Every day at 09:00", "Wed at 19:00", "Mon, Wed at 07:30", "28 Dec at 18:00". */
export function describeSchedule(rule: ReminderRule): string {
  const at = clock(rule.timeOfDay);
  if (rule.onceDate) return `${rule.onceDate} at ${at}`;
  if (rule.daysOfWeek.length === 0) return `Every day at ${at}`;
  const days = [...rule.daysOfWeek]
    .sort((a, b) => a - b)
    .map((d) => WEEKDAYS[d]);
  return `${days.join(', ')} at ${at}`;
}

export type ScheduleMode = 'daily' | 'weekly' | 'once';

/** In-app places a reminder can point to; the rule stores only the path. */
export const LINK_CHOICES: { value: string | null; label: string }[] = [
  { value: null, label: 'Nothing' },
  { value: '/wellness#log-sleep', label: 'Log sleep' },
  { value: '/body-comp', label: 'Body composition' },
  { value: '/health', label: 'Health' },
  { value: '/lift', label: 'Lift' },
  { value: '/nutrition', label: 'Nutrition' },
  { value: '/', label: 'Home' },
];

export const SKIP_CHOICES: { value: SkipRule; label: string }[] = [
  { value: 'none', label: 'Always remind me' },
  { value: 'sleep_logged', label: "Skip if last night's sleep is logged" },
  { value: 'weight_logged', label: 'Skip if my weight is logged that day' },
];

export interface ReminderDraft {
  title: string;
  message: string;
  mode: ScheduleMode;
  days: number[];
  onceDate: string;
  timeOfDay: string;
  channels: Channel[];
}

/** What is wrong with a draft, in words that say what was received; null when it can be saved. */
export function checkReminder(d: ReminderDraft): string | null {
  if (!d.title.trim()) return 'Give the reminder a title.';
  if (d.title.trim().length > 120)
    return `The title is ${d.title.trim().length} characters; the limit is 120.`;
  if (d.message.trim().length > 500)
    return `The message is ${d.message.trim().length} characters; the limit is 500.`;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.timeOfDay))
    return `Time must be HH:MM, got "${d.timeOfDay}".`;
  if (d.channels.length === 0)
    return 'Choose where to be notified: Telegram, this phone, or both.';
  if (d.mode === 'weekly' && d.days.length === 0)
    return 'Choose at least one day of the week.';
  if (d.mode === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(d.onceDate)) {
    return `Choose the date, got "${d.onceDate}".`;
  }
  return null;
}

/**
 * "Last night's sleep is logged" (the sleep reminder's skip rule, on the server and
 * on the phone): a night counts only when it ends on the local date the reminder is
 * for. Sleep rows are dated by the day you wake, so yesterday's night is the one
 * BEFORE last night and must not silence today's 09:00 prompt (MZY-649).
 */
export const sleepLoggedFor = (
  newestNightDate: string | null | undefined,
  localDate: string,
): boolean => newestNightDate === localDate;
