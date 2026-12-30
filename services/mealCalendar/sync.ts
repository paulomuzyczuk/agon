import { logger } from '../logger';
import { getValidAccessToken } from '../googleCalendar/oauth';
import { ensureCalendar } from '../googleCalendar/calendars';
import {
  insertEvent,
  patchEvent,
  listAllEvents,
} from '../googleCalendar/client';
import { DEFAULT_TIME_ZONE } from '../googleCalendar/eventMap';
import type {
  CalendarEventInput,
  EventResource,
} from '../googleCalendar/types';
import { listMealTemplatesByContext } from '../mealTemplates';
import {
  MEAL_CALENDAR_CONTEXT,
  MEAL_RECURRENCE_END_DATE,
  MEAL_SLOTS,
  recurrenceUntil,
  type MealSlot,
} from './slots';
import {
  HASH_KEY,
  SLOT_KEY,
  buildDescription,
  buildMealEvent,
  describeSlotItems,
  eventFingerprint,
  fingerprint,
  pickOptions,
  type TemplateLike,
} from './build';

// Generate the "Agon Meals" calendar from the usual-meal templates. One recurring
// daily event per slot; its description lists the slot's items from the
// "Option A" (Primary) and "Option B" (Secondary) templates of context
// `cut_day`. Stateless: each event we own carries two private markers, its slot
// and a fingerprint of what we last pushed. Rules:
//   - nothing differs        -> no API call (apply twice changes nothing);
//   - fingerprint of the live event != the stored one -> someone edited it in
//     Calendar: hand edits win, we leave it alone and say so;
//   - template changed       -> ONE patch of that event;
//   - slot with no items in either template -> no event is created and an
//     existing one is left untouched (we never delete);
//   - an old unmarked event from the retired scripts (same title, recurring,
//     "<b>Primary:</b>" description) is adopted once instead of duplicated.

export type SlotAction =
  | 'created'
  | 'updated'
  | 'adopted'
  | 'unchanged'
  | 'hand-edited'
  | 'no-items'
  | 'expired';

export interface MealSyncResult {
  dryRun: boolean;
  slots: { slot: string; action: SlotAction }[];
  writes: number;
}

export interface MealSyncDeps {
  getAccessToken: () => Promise<string>;
  ensureMealsCalendar: (token: string) => Promise<string>;
  listEvents: (token: string, calendarId: string) => Promise<EventResource[]>;
  insert: (
    token: string,
    calendarId: string,
    event: CalendarEventInput,
  ) => Promise<EventResource>;
  patch: (
    token: string,
    calendarId: string,
    eventId: string,
    event: CalendarEventInput,
  ) => Promise<EventResource>;
  loadTemplates: () => Promise<TemplateLike[]>;
  /** Today as YYYY-MM-DD in the calendar's time zone. */
  today: () => string;
}

const defaultDeps: MealSyncDeps = {
  getAccessToken: () => getValidAccessToken(),
  ensureMealsCalendar: (token) => ensureCalendar(token, 'meals'),
  listEvents: (token, calendarId) => listAllEvents(token, calendarId),
  insert: (token, calendarId, event) => insertEvent(token, calendarId, event),
  patch: (token, calendarId, id, event) =>
    patchEvent(token, calendarId, id, event),
  loadTemplates: async () =>
    (await listMealTemplatesByContext(MEAL_CALENDAR_CONTEXT)).map((t) => ({
      name: t.name,
      items: t.items,
    })),
  today: () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIME_ZONE }).format(
      new Date(),
    ),
};

function markers(
  slot: MealSlot,
  fp: string,
): { private: Record<string, string> } {
  return { private: { [SLOT_KEY]: slot.key, [HASH_KEY]: fp } };
}

function isLegacy(e: EventResource, slot: MealSlot): boolean {
  return (
    !e.extendedProperties?.private?.[SLOT_KEY] &&
    e.summary === `${slot.emoji} ${slot.title}` &&
    !!e.recurrence?.length &&
    (e.description ?? '').startsWith('<b>Primary:</b>')
  );
}

type Plan =
  | { action: 'created'; event: CalendarEventInput }
  | { action: 'updated' | 'adopted'; id: string; event: CalendarEventInput }
  | { action: Exclude<SlotAction, 'created' | 'updated' | 'adopted'> };

function planSlot(
  slot: MealSlot,
  description: string | null,
  events: EventResource[],
  today: string,
): Plan {
  if (description === null) return { action: 'no-items' };
  const owned = events.find(
    (e) => e.extendedProperties?.private?.[SLOT_KEY] === slot.key,
  );
  const existing = owned ?? events.find((e) => isLegacy(e, slot));
  if (!existing) {
    if (today > MEAL_RECURRENCE_END_DATE) return { action: 'expired' };
    return {
      action: 'created',
      event: withMarkers(buildMealEvent(slot, description, today), slot),
    };
  }
  // Keep the series' own start date; only the content is ours to change.
  const startDate = (existing.start?.dateTime ?? `${today}T`).slice(0, 10);
  const desired = withMarkers(
    buildMealEvent(slot, description, startDate),
    slot,
  );
  if (owned) {
    const stored = owned.extendedProperties?.private?.[HASH_KEY];
    if (stored !== eventFingerprint(owned)) return { action: 'hand-edited' };
    if (stored === fingerprint(desired)) return { action: 'unchanged' };
  }
  return {
    action: owned ? 'updated' : 'adopted',
    id: existing.id,
    event: desired,
  };
}

function withMarkers(
  event: CalendarEventInput,
  slot: MealSlot,
): CalendarEventInput {
  return { ...event, extendedProperties: markers(slot, fingerprint(event)) };
}

export async function syncMealCalendar(
  opts: { dryRun?: boolean } = {},
  deps: MealSyncDeps = defaultDeps,
): Promise<MealSyncResult> {
  const dryRun = opts.dryRun ?? false;
  const { primary, secondary } = pickOptions(await deps.loadTemplates());
  const token = await deps.getAccessToken();
  const calendarId = await deps.ensureMealsCalendar(token);
  const events = await deps.listEvents(token, calendarId);
  const today = deps.today();
  const result: MealSyncResult = { dryRun, slots: [], writes: 0 };

  for (const slot of MEAL_SLOTS) {
    const p = describeSlotItems(primary, slot.key);
    const s = describeSlotItems(secondary, slot.key);
    const plan = planSlot(
      slot,
      p || s ? buildDescription(p, s) : null,
      events,
      today,
    );
    if (
      plan.action === 'created' ||
      plan.action === 'updated' ||
      plan.action === 'adopted'
    ) {
      result.writes += 1;
      if (!dryRun) {
        if (plan.action === 'created') {
          await deps.insert(token, calendarId, plan.event);
        } else {
          await deps.patch(token, calendarId, plan.id, plan.event);
        }
      }
    }
    result.slots.push({ slot: slot.key, action: plan.action });
    logger.info('meal calendar slot', {
      job: 'gcal-sync-meals',
      slot: slot.key,
      action: plan.action,
      dryRun,
    });
  }
  return result;
}

export function describeMealSync(r: MealSyncResult): string {
  const lines = r.slots.map((s) => `  ${s.slot}: ${s.action}`);
  const head = r.dryRun
    ? `Dry run: ${r.writes} calendar write(s) would happen (recurrence ends ${MEAL_RECURRENCE_END_DATE}, UNTIL ${recurrenceUntil()}).`
    : `Meals calendar synced: ${r.writes} calendar write(s).`;
  return [head, ...lines].join('\n');
}
