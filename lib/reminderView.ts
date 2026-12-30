import {
  clock,
  type Channel,
  type ReminderRule,
  type SkipRule,
} from './reminders';
import { live, type ReplicaTables } from './sync/replicaState';

// Reminder rules rebuilt from the device replica (MZY-649), newest first, so the
// page lists them offline. Counterpart of services/reminders.ts loadTelegramRules
// (that one is server-side and only enabled rules).

export interface HistoryEntry {
  id: string;
  title: string;
  scheduledFor: string;
  channel: string;
  status: string;
  detail: string | null;
}

export function rulesView(tables: ReplicaTables): ReminderRule[] {
  return live(tables, 'notification_rules')
    .sort((a, b) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
    )
    .map((r) => ({
      id: String(r.id),
      title: String(r.title),
      message: r.message == null ? null : String(r.message),
      daysOfWeek: Array.isArray(r.days_of_week)
        ? (r.days_of_week as number[])
        : [],
      onceDate: r.once_date == null ? null : String(r.once_date),
      timeOfDay: clock(String(r.time_of_day)),
      skipIf: (r.skip_if as SkipRule) ?? 'none',
      link: r.link == null ? null : String(r.link),
      channels:
        Array.isArray(r.channels) && r.channels.length > 0
          ? (r.channels as Channel[])
          : ['telegram'],
      enabled: r.enabled !== false,
    }));
}
