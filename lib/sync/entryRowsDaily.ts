import type { SyncRow } from '../outboxQueue';

// Rows for entries the athlete makes day to day: a night or nap logged by hand
// (MZY-652, MZY-653) and a reminder rule (MZY-649). Split out of entryRows.ts, which
// re-exports everything here, so both stay under the file-size cap. Pure.

type NewId = () => string;

const opt = <T>(v: T | undefined | ''): T | null =>
  v === undefined || v === '' ? null : v;

/**
 * A night or a nap logged by hand (MZY-652, MZY-653). For a night, `existingId` is
 * the manual night already on that date, if any: writing to its id updates it in
 * place, so one date never holds two manual nights (their hours would add up).
 * A nap always gets a fresh id: a day can hold several.
 */
export function manualSleepRows(
  input: {
    date: string;
    night: {
      startAt: string;
      endAt: string;
      timeInBed: number;
      minutesAsleep: number;
      minutesAwake: number;
    };
    notes?: string;
    existingId?: string | null;
    kind?: 'night' | 'nap';
  },
  newId: NewId,
): SyncRow[] {
  const nap = input.kind === 'nap';
  return [
    {
      table: 'sleep_sessions',
      id: nap ? newId() : (input.existingId ?? newId()),
      values: {
        date: input.date,
        source: 'manual',
        start_at: input.night.startAt,
        end_at: input.night.endAt,
        is_main_sleep: !nap,
        minutes_asleep: input.night.minutesAsleep,
        minutes_awake: input.night.minutesAwake,
        time_in_bed: input.night.timeInBed,
        notes: opt(input.notes),
        deleted_at: null,
      },
    },
  ];
}

export interface ReminderInput {
  title: string;
  message?: string;
  /** 0 = Sunday to 6 = Saturday; empty = every day. */
  daysOfWeek: number[];
  onceDate?: string | null;
  /** HH:MM. */
  timeOfDay: string;
  skipIf: 'none' | 'sleep_logged' | 'weight_logged';
  link?: string | null;
  /** Delivery channels; default Telegram only. */
  channels?: ('telegram' | 'device')[];
  enabled?: boolean;
}

/**
 * A reminder rule (MZY-649). `id` set = edit that rule in place; every field is
 * written so an edit that clears the message or the link really clears it.
 */
export function reminderRows(
  input: ReminderInput,
  id: string | null,
  newId: NewId,
): SyncRow[] {
  return [
    {
      table: 'notification_rules',
      id: id ?? newId(),
      values: {
        title: input.title.trim(),
        message: opt(input.message?.trim()),
        days_of_week: input.onceDate
          ? []
          : [...new Set(input.daysOfWeek)].sort(),
        once_date: input.onceDate ?? null,
        time_of_day: input.timeOfDay,
        skip_if: input.skipIf,
        link: input.link ?? null,
        channels: input.channels?.length
          ? [...new Set(input.channels)].sort()
          : ['telegram'],
        enabled: input.enabled ?? true,
        deleted_at: null,
      },
    },
  ];
}

/** Pause or resume a reminder without touching anything else. */
export function reminderEnabledRows(id: string, enabled: boolean): SyncRow[] {
  return [{ table: 'notification_rules', id, values: { enabled } }];
}
