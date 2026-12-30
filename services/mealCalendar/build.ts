import { createHash } from 'node:crypto';
import { DEFAULT_TIME_ZONE } from '../googleCalendar/eventMap';
import type {
  CalendarEventInput,
  EventResource,
} from '../googleCalendar/types';
import { recurrenceUntil, type MealSlot } from './slots';

// Pure event building + fingerprinting for the Meals calendar sync.

export interface TemplateItem {
  mealSlot: string;
  foodName: string;
  quantity: number;
}
export interface TemplateLike {
  name: string;
  items: TemplateItem[];
}

export const SLOT_KEY = 'agonMealSlot';
export const HASH_KEY = 'agonMealHash';

const pad = (n: number): string => String(n).padStart(2, '0');

/** "Primary" is the template named "... Option A", "Secondary" the one named "... Option B". */
export function pickOptions(templates: TemplateLike[]): {
  primary: TemplateLike | null;
  secondary: TemplateLike | null;
} {
  const sorted = [...templates].sort((a, b) => a.name.localeCompare(b.name));
  return {
    primary: sorted.find((t) => /option\s*a\b/i.test(t.name)) ?? null,
    secondary: sorted.find((t) => /option\s*b\b/i.test(t.name)) ?? null,
  };
}

function formatQty(q: number): string {
  return String(Number(q.toFixed(2)));
}

/** "egg ×3, wholemeal bread ×2" for one slot of one template ('' when it has none). */
export function describeSlotItems(
  t: TemplateLike | null,
  slot: string,
): string {
  if (!t) return '';
  const text = t.items
    .filter((i) => i.mealSlot === slot)
    .map((i) => `${i.foodName} ×${formatQty(i.quantity)}`)
    .join(', ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

export function buildDescription(primary: string, secondary: string): string {
  const parts: string[] = [];
  if (primary) parts.push(`<b>Primary:</b> ${primary}`, '');
  if (secondary) parts.push(`<b>Secondary:</b> ${secondary}`, '');
  parts.push('Planned by Agon');
  return parts.join('<br>');
}

function addMinutes(hour: number, minute: number, add: number) {
  const total = hour * 60 + minute + add;
  return { hour: Math.floor(total / 60), minute: total % 60 };
}

/** The event body for a slot starting on `startDate` (YYYY-MM-DD). */
export function buildMealEvent(
  slot: MealSlot,
  description: string,
  startDate: string,
  endDate?: string,
): CalendarEventInput {
  const end = addMinutes(slot.hour, slot.minute, slot.durationMin);
  const event: CalendarEventInput = {
    summary: `${slot.emoji} ${slot.title}`,
    description,
    start: {
      dateTime: `${startDate}T${pad(slot.hour)}:${pad(slot.minute)}:00`,
      timeZone: DEFAULT_TIME_ZONE,
    },
    end: {
      dateTime: `${startDate}T${pad(end.hour)}:${pad(end.minute)}:00`,
      timeZone: DEFAULT_TIME_ZONE,
    },
    recurrence: [`RRULE:FREQ=DAILY;UNTIL=${recurrenceUntil(endDate)}`],
  };
  return event;
}

type Fingerprintable = {
  summary?: string;
  description?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  recurrence?: string[];
};

const hhmm = (dt?: string): string => (dt ? dt.slice(11, 16) : '');

/**
 * What a person can edit in Calendar, reduced to comparable text: title, notes,
 * time of day and recurrence (not the start DATE, which moves as the series is
 * created on different days). Same function for what we push and what we read
 * back, so "current != last pushed" means someone changed it by hand.
 */
export function fingerprint(e: Fingerprintable): string {
  const basis = JSON.stringify([
    e.summary ?? '',
    e.description ?? '',
    hhmm(e.start?.dateTime),
    hhmm(e.end?.dateTime),
    e.recurrence ?? [],
  ]);
  return createHash('sha256').update(basis).digest('hex').slice(0, 16);
}

export const eventFingerprint = (e: EventResource): string => fingerprint(e);
