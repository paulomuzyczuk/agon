import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { upsertFood } from '@/services/foods';
import {
  upsertMealTemplate,
  listMealTemplatesByContext,
} from '@/services/mealTemplates';
import {
  syncMealCalendar,
  type MealSyncDeps,
} from '@/services/mealCalendar/sync';
import type {
  CalendarEventInput,
  EventResource,
} from '@/services/googleCalendar/types';

// Integration lane (agon_test). MZY-664: the Meals calendar follows the meal
// templates. A FAKE in-memory calendar stands in for Google; no network, no
// credentials. Everything fictional and prefixed zz.

const FOOD = {
  servingQty: 1,
  servingUnit: 'unit',
  carbsG: 10,
  proteinG: 5,
  fatG: 2,
  kcal: 90,
};
const A = 'zz-cal Cut Day Option A';
const B = 'zz-cal Cut Day Option B';

type Stored = EventResource & { end?: { dateTime?: string } };

function fakeCalendar() {
  const store: Stored[] = [];
  const calls = { insert: 0, patch: 0 };
  let n = 0;
  const toStored = (id: string, e: CalendarEventInput): Stored => ({
    id,
    summary: e.summary,
    description: e.description,
    // Google answers with an offset on the time; the sync must cope.
    start: {
      dateTime: `${e.start.dateTime}+01:00`,
      timeZone: e.start.timeZone,
    },
    end: { dateTime: `${e.end.dateTime}+01:00` },
    recurrence: e.recurrence,
    extendedProperties: e.extendedProperties,
  });
  const deps: MealSyncDeps = {
    getAccessToken: async () => 'fake-token',
    ensureMealsCalendar: async () => 'fake-cal',
    listEvents: async () => store.map((s) => ({ ...s })),
    insert: async (_t, _c, e) => {
      calls.insert += 1;
      n += 1;
      const s = toStored(`ev${n}`, e);
      store.push(s);
      return { id: s.id };
    },
    patch: async (_t, _c, id, e) => {
      calls.patch += 1;
      const i = store.findIndex((s) => s.id === id);
      store[i] = toStored(id, e);
      return { id };
    },
    loadTemplates: async () =>
      (await listMealTemplatesByContext('cut_day')).filter((t) =>
        t.name.startsWith('zz-'),
      ),
    today: () => '2027-01-10',
  };
  return { store, calls, deps };
}

async function seed(over: { bQty?: number } = {}) {
  await upsertFood({ name: 'zz Oats', ...FOOD });
  await upsertFood({ name: 'zz Milk', ...FOOD });
  await upsertMealTemplate({
    name: A,
    context: 'cut_day',
    items: [
      { mealSlot: 'breakfast', food: 'zz Oats', quantity: 2 },
      { mealSlot: 'lunch', food: 'zz Milk', quantity: 1 },
    ],
  });
  await upsertMealTemplate({
    name: B,
    context: 'cut_day',
    items: [
      { mealSlot: 'breakfast', food: 'zz Milk', quantity: over.bQty ?? 3 },
    ],
  });
}

async function clean() {
  await query(`DELETE FROM public.meal_templates WHERE name LIKE 'zz-cal%'`);
  await query(`DELETE FROM public.foods WHERE name LIKE 'zz%'`);
}

beforeAll(async () => {
  loadEnv();
  await clean();
});
afterAll(async () => {
  await clean();
  await closeDbPool();
});
beforeEach(async () => {
  await clean();
  await seed();
});

const actions = (r: { slots: { slot: string; action: string }[] }) =>
  Object.fromEntries(r.slots.map((s) => [s.slot, s.action]));

test('creates one event per slot with items, none for empty slots', async () => {
  const { deps, store, calls } = fakeCalendar();
  const r = await syncMealCalendar({}, deps);
  expect(actions(r)).toEqual({
    breakfast: 'created',
    lunch: 'created',
    snack: 'no-items',
    dinner: 'no-items',
    post_workout: 'no-items',
  });
  expect(calls).toEqual({ insert: 2, patch: 0 });
  const b = store.find((s) => s.summary?.includes('Breakfast'))!;
  expect(b.description).toContain('<b>Primary:</b> Zz Oats ×2');
  expect(b.description).toContain('<b>Secondary:</b> Zz Milk ×3');
  expect(b.recurrence?.[0]).toContain('UNTIL=20270331T235959Z');
});

test('applying twice changes nothing: no second write, no duplicate', async () => {
  const { deps, store, calls } = fakeCalendar();
  await syncMealCalendar({}, deps);
  const before = JSON.stringify(store);
  const r = await syncMealCalendar({}, deps);
  expect(r.writes).toBe(0);
  expect(actions(r).breakfast).toBe('unchanged');
  expect(calls).toEqual({ insert: 2, patch: 0 });
  expect(JSON.stringify(store)).toBe(before);
});

test('a template change is one update of the matching event only', async () => {
  const { deps, store, calls } = fakeCalendar();
  await syncMealCalendar({}, deps);
  await seed({ bQty: 4 });
  const r = await syncMealCalendar({}, deps);
  expect(actions(r)).toMatchObject({
    breakfast: 'updated',
    lunch: 'unchanged',
  });
  expect(calls.patch).toBe(1);
  expect(store).toHaveLength(2);
  expect(
    store.find((s) => s.summary?.includes('Breakfast'))!.description,
  ).toContain('×4');
  expect((await syncMealCalendar({}, deps)).writes).toBe(0);
});

test('a hand-edited event is never overwritten', async () => {
  const { deps, store, calls } = fakeCalendar();
  await syncMealCalendar({}, deps);
  const b = store.find((s) => s.summary?.includes('Breakfast'))!;
  b.description = 'my own breakfast notes';
  await seed({ bQty: 5 });
  const r = await syncMealCalendar({}, deps);
  expect(actions(r).breakfast).toBe('hand-edited');
  expect(b.description).toBe('my own breakfast notes');
  expect(calls.patch).toBe(0);
});

test('a hand-moved time is kept too', async () => {
  const { deps, store, calls } = fakeCalendar();
  await syncMealCalendar({}, deps);
  const b = store.find((s) => s.summary?.includes('Breakfast'))!;
  b.start = { dateTime: '2027-01-10T09:15:00+01:00' };
  await seed({ bQty: 6 });
  expect(actions(await syncMealCalendar({}, deps)).breakfast).toBe(
    'hand-edited',
  );
  expect(calls.patch).toBe(0);
});

test('an old unmarked event from the retired scripts is adopted, not duplicated', async () => {
  const { deps, store, calls } = fakeCalendar();
  store.push({
    id: 'legacy1',
    summary: '🍳 Breakfast',
    description: '<b>Primary:</b> old text<br><br>Planned by Agon',
    start: { dateTime: '2026-09-07T08:00:00+02:00' },
    end: { dateTime: '2026-09-07T08:20:00+02:00' },
    recurrence: ['RRULE:FREQ=DAILY;UNTIL=20261220T000000Z'],
  });
  const r = await syncMealCalendar({}, deps);
  expect(actions(r).breakfast).toBe('adopted');
  expect(calls).toEqual({ insert: 1, patch: 1 });
  expect(store.filter((s) => s.summary?.includes('Breakfast'))).toHaveLength(1);
  expect(store[0]!.start?.dateTime?.slice(0, 10)).toBe('2026-09-07');
  expect((await syncMealCalendar({}, deps)).writes).toBe(0);
});

test('dry run plans the writes and makes none', async () => {
  const { deps, store, calls } = fakeCalendar();
  const r = await syncMealCalendar({ dryRun: true }, deps);
  expect(r.writes).toBe(2);
  expect(store).toHaveLength(0);
  expect(calls).toEqual({ insert: 0, patch: 0 });
});

test('a slot that loses all its items leaves its event untouched', async () => {
  const { deps, store, calls } = fakeCalendar();
  await syncMealCalendar({}, deps);
  await upsertMealTemplate({ name: A, context: 'cut_day', items: [] });
  await upsertMealTemplate({ name: B, context: 'cut_day', items: [] });
  const r = await syncMealCalendar({}, deps);
  expect(actions(r).breakfast).toBe('no-items');
  expect(store).toHaveLength(2);
  expect(calls.patch).toBe(0);
});
