// The five standing daily events of the "Agon Meals" calendar: slot key, title,
// time and length. The FOOD in each event is never here: it is read from the
// meal templates (services/mealCalendar/sync.ts), so a template edit reaches
// Calendar through `pnpm gcal:sync-meals`.

export interface MealSlot {
  /** Matches meal_template_items.meal_slot. */
  key: 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'post_workout';
  emoji: string;
  title: string;
  hour: number;
  minute: number;
  durationMin: number;
}

export const MEAL_SLOTS: MealSlot[] = [
  {
    key: 'breakfast',
    emoji: '🍳',
    title: 'Breakfast',
    hour: 8,
    minute: 0,
    durationMin: 20,
  },
  {
    key: 'lunch',
    emoji: '🍽️',
    title: 'Lunch',
    hour: 12,
    minute: 30,
    durationMin: 30,
  },
  {
    key: 'snack',
    emoji: '🍎',
    title: 'Snack',
    hour: 16,
    minute: 30,
    durationMin: 15,
  },
  {
    key: 'dinner',
    emoji: '🌙',
    title: 'Dinner',
    hour: 19,
    minute: 0,
    durationMin: 30,
  },
  // Timed to the weekday late lift rather than the midday run.
  {
    key: 'post_workout',
    emoji: '🥤',
    title: 'Post-workout',
    hour: 22,
    minute: 15,
    durationMin: 15,
  },
];

/** Which meal templates feed the calendar: this context only (office_* and unemployment_block* stay off). */
export const MEAL_CALENDAR_CONTEXT = 'cut_day';

/** Last day (local, inclusive) the recurring events run. Change here to extend or end the series. */
export const MEAL_RECURRENCE_END_DATE = '2027-03-31';

/** RRULE UNTIL for the end date: end of that day in UTC, so the late slot on the last day is included. */
export function recurrenceUntil(
  endDate: string = MEAL_RECURRENCE_END_DATE,
): string {
  return `${endDate.replaceAll('-', '')}T235959Z`;
}
