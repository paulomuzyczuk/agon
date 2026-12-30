import {
  clock,
  firesOn,
  localDateOf,
  zonedInstant,
  type ReminderRule,
} from './reminders';

// The phone's side of the reminders (MZY-654): which notifications to schedule on
// the device. Android's local notifications cannot run code when they fire, so the
// device plans concrete occurrences for the next days and re-plans whenever the
// rules change, the app opens, or something is logged. Pure: the same schedule
// maths as the server loop (lib/reminders.ts), no clock, no Capacitor.

export interface PlanFacts {
  /** "Last night's sleep" has data (the home brief's sleep for today). */
  sleepLoggedToday: boolean;
  /** A weight was logged today. */
  weightLoggedToday: boolean;
}

export interface PlannedNotification {
  /** Stable positive 31-bit id from the rule and the local date, so a re-plan is idempotent. */
  id: number;
  ruleId: string;
  localDate: string;
  at: Date;
  title: string;
  body: string;
  link: string | null;
}

export const PLAN_HORIZON_DAYS = 7;
const MAX_PLANNED = 60;
const MIN_LEAD_MS = 5_000;

/** FNV-1a over the key, folded into a positive 31-bit integer (Android notification ids are ints). */
export function notificationId(ruleId: string, localDate: string): number {
  let h = 0x811c9dc5;
  for (const ch of `${ruleId}|${localDate}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) & 0x7fffffff;
}

function shiftDate(dateISO: string, days: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The skip rule only applies to today: tomorrow's sleep or weight cannot be logged yet. */
function skippedToday(rule: ReminderRule, facts: PlanFacts): boolean {
  if (rule.skipIf === 'sleep_logged') return facts.sleepLoggedToday;
  if (rule.skipIf === 'weight_logged') return facts.weightLoggedToday;
  return false;
}

/** Notifications to schedule on the phone: enabled rules that include the device channel. */
export function planDeviceNotifications(
  rules: ReminderRule[],
  now: Date,
  tz: string,
  facts: PlanFacts,
  horizonDays = PLAN_HORIZON_DAYS,
): PlannedNotification[] {
  const today = localDateOf(now, tz);
  const planned: PlannedNotification[] = [];
  for (const rule of rules) {
    if (!rule.enabled || !rule.channels.includes('device')) continue;
    for (let i = 0; i <= horizonDays; i++) {
      const localDate = shiftDate(today, i);
      if (!firesOn(rule, localDate)) continue;
      const at = zonedInstant(localDate, clock(rule.timeOfDay), tz);
      if (at.getTime() - now.getTime() < MIN_LEAD_MS) continue;
      if (localDate === today && skippedToday(rule, facts)) continue;
      planned.push({
        id: notificationId(rule.id, localDate),
        ruleId: rule.id,
        localDate,
        at,
        title: rule.title,
        body: rule.message ?? '',
        link: rule.link,
      });
    }
  }
  return planned
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MAX_PLANNED);
}
