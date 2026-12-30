import {
  pickOptions,
  describeSlotItems,
  buildDescription,
  fingerprint,
  buildMealEvent,
} from '@/services/mealCalendar/build';
import { MEAL_SLOTS, recurrenceUntil } from '@/services/mealCalendar/slots';

const t = (name: string, items: [string, string, number][]) => ({
  name,
  items: items.map(([mealSlot, foodName, quantity]) => ({
    mealSlot,
    foodName,
    quantity,
  })),
});

describe('meal calendar building', () => {
  it('maps Option A to Primary and Option B to Secondary', () => {
    const a = t('X Option A', []);
    const b = t('X Option B', []);
    expect(pickOptions([b, a])).toEqual({ primary: a, secondary: b });
    expect(pickOptions([t('other', [])])).toEqual({
      primary: null,
      secondary: null,
    });
  });

  it('lists a slot as "food ×qty" and omits a missing option', () => {
    const a = t('A Option A', [
      ['lunch', 'rice', 1],
      ['lunch', 'beans', 0.5],
      ['dinner', 'x', 1],
    ]);
    expect(describeSlotItems(a, 'lunch')).toBe('Rice ×1, beans ×0.5');
    expect(describeSlotItems(a, 'snack')).toBe('');
    expect(buildDescription('Rice ×1', '')).toBe(
      '<b>Primary:</b> Rice ×1<br><br>Planned by Agon',
    );
  });

  it('ends the recurrence at the end of the configured day (UTC) and keeps slot times', () => {
    expect(recurrenceUntil('2027-03-31')).toBe('20270331T235959Z');
    const post = MEAL_SLOTS.find((s) => s.key === 'post_workout')!;
    const e = buildMealEvent(post, 'd', '2027-01-10');
    expect(e.start.dateTime).toBe('2027-01-10T22:15:00');
    expect(e.end.dateTime).toBe('2027-01-10T22:30:00');
  });

  it('fingerprints content and time of day, not the start date or offset', () => {
    const post = MEAL_SLOTS[0]!;
    const e1 = buildMealEvent(post, 'd', '2027-01-10');
    const e2 = buildMealEvent(post, 'd', '2027-02-01');
    expect(fingerprint(e1)).toBe(fingerprint(e2));
    expect(
      fingerprint({ ...e1, start: { dateTime: '2027-01-10T08:00:00+01:00' } }),
    ).toBe(fingerprint(e1));
    expect(fingerprint({ ...e1, description: 'e' })).not.toBe(fingerprint(e1));
  });
});
