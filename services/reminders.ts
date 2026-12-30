import { query } from './db';
import { logger } from './logger';
import { getHomeBrief } from './homeBrief';
import {
  dueOccurrences,
  reminderText,
  sleepLoggedFor,
  type Channel,
  type ReminderRule,
  type SkipRule,
} from '../lib/reminders';

// The reminder loop's work (MZY-649). Every minute the bot asks which rules are
// due, claims each occurrence in notification_log (the unique key makes a second
// loop or a restart harmless), applies the skip rule, and sends on Telegram.
// Delivery is AT MOST ONCE on purpose: the claim is written before the send, so a
// crash in between loses that one reminder instead of repeating it.

interface RuleRow {
  id: string;
  title: string;
  message: string | null;
  days_of_week: number[];
  once_date: string | null;
  time_of_day: string;
  skip_if: SkipRule;
  link: string | null;
  channels: Channel[];
  enabled: boolean;
}

const toRule = (r: RuleRow): ReminderRule => ({
  id: r.id,
  title: r.title,
  message: r.message,
  daysOfWeek: r.days_of_week,
  onceDate: r.once_date,
  timeOfDay: r.time_of_day,
  skipIf: r.skip_if,
  link: r.link,
  channels: r.channels,
  enabled: r.enabled,
});

/** Rules that deliver on Telegram: enabled, not deleted. */
export async function loadTelegramRules(): Promise<ReminderRule[]> {
  const { rows } = await query<RuleRow>(
    `SELECT id, title, message, days_of_week, to_char(once_date, 'YYYY-MM-DD') AS once_date,
            to_char(time_of_day, 'HH24:MI') AS time_of_day, skip_if, link, channels, enabled
       FROM public.notification_rules
      WHERE deleted_at IS NULL AND enabled AND 'telegram' = ANY (channels)`,
  );
  return rows.map(toRule);
}

/** Why a reminder is not needed, or null when it should be sent. */
export async function skipReason(
  skip: SkipRule,
  localDate: string,
): Promise<string | null> {
  if (skip === 'sleep_logged') {
    const night = (await getHomeBrief(localDate)).sleep;
    return sleepLoggedFor(night?.date, localDate)
      ? 'sleep is already logged'
      : null;
  }
  if (skip === 'weight_logged') {
    const { rows } = await query(
      `SELECT 1 FROM public.body_metrics WHERE date = $1::date AND weight_kg IS NOT NULL LIMIT 1`,
      [localDate],
    );
    return rows.length > 0 ? 'weight is already logged' : null;
  }
  return null;
}

export interface ReminderDeps {
  now: () => Date;
  /** The athlete's IANA time zone. */
  tz: string;
  send: (text: string) => Promise<void>;
  appUrl?: string | null;
  graceMinutes?: number;
}

export interface RunSummary {
  sent: number;
  skipped: number;
  failed: number;
}

async function setStatus(id: string, status: string, detail: string | null) {
  await query(
    `UPDATE public.notification_log SET status = $2, detail = $3 WHERE id = $1`,
    [id, status, detail],
  );
}

/** Handle every due occurrence once. Never throws for one failing reminder. */
export async function runDueReminders(deps: ReminderDeps): Promise<RunSummary> {
  const summary: RunSummary = { sent: 0, skipped: 0, failed: 0 };
  const now = deps.now();
  for (const rule of await loadTelegramRules()) {
    for (const occ of dueOccurrences(rule, now, deps.tz, deps.graceMinutes)) {
      const claim = await query<{ id: string }>(
        `INSERT INTO public.notification_log (rule_id, title, scheduled_for, channel, status)
         VALUES ($1, $2, $3, 'telegram', 'pending')
         ON CONFLICT (rule_id, scheduled_for, channel) DO NOTHING
         RETURNING id`,
        [rule.id, rule.title, occ.scheduledFor.toISOString()],
      );
      const logId = claim.rows[0]?.id;
      if (!logId) continue; // already handled by an earlier tick
      try {
        const why = await skipReason(rule.skipIf, occ.localDate);
        if (why) {
          await setStatus(logId, 'skipped', why);
          summary.skipped += 1;
          continue;
        }
        await deps.send(reminderText(rule, deps.appUrl));
        await setStatus(logId, 'sent', null);
        summary.sent += 1;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        logger.error(
          'reminder failed',
          { job: 'reminders', rule: rule.id },
          err,
        );
        await setStatus(logId, 'failed', detail.slice(0, 300)).catch(
          () => undefined,
        );
        summary.failed += 1;
      }
    }
  }
  return summary;
}

/** Run the check every `intervalMs`; a failing tick is logged and the next one still runs. */
export function startReminderLoop(
  deps: ReminderDeps,
  intervalMs = 60_000,
): () => void {
  const tick = () =>
    runDueReminders(deps).catch((err) =>
      logger.error('reminder tick failed', { job: 'reminders' }, err),
    );
  void tick();
  const timer = setInterval(tick, intervalMs);
  return () => clearInterval(timer);
}

export interface HistoryEntry {
  id: string;
  title: string;
  scheduledFor: string;
  channel: string;
  status: string;
  detail: string | null;
}

/** The most recent occurrences handled, newest first. */
export async function listReminderHistory(limit = 30): Promise<HistoryEntry[]> {
  const { rows } = await query<{
    id: string;
    title: string;
    scheduled_for: string;
    channel: string;
    status: string;
    detail: string | null;
  }>(
    `SELECT id, title, scheduled_for, channel, status, detail
       FROM public.notification_log ORDER BY scheduled_for DESC LIMIT $1`,
    [Math.min(Math.max(Math.floor(limit), 1), 200)],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    scheduledFor: new Date(r.scheduled_for).toISOString(),
    channel: r.channel,
    status: r.status,
    detail: r.detail,
  }));
}
