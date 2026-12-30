import {
  checkReminder,
  describeSchedule,
  dueOccurrences,
  firesOn,
  localDateOf,
  reminderText,
  sleepLoggedFor,
  weekdayOf,
  zonedInstant,
  type ReminderRule,
} from '@/lib/reminders';

// Fictional rules, far-future dates (MZY-649). Zone: Europe/Berlin (UTC+1 in
// winter, UTC+2 in summer; 2031 changes on 30 March and 26 October).
const TZ = 'Europe/Berlin';
const rule = (over: Partial<ReminderRule> = {}): ReminderRule => ({
  id: 'r1',
  title: "Log last night's sleep",
  message: null,
  daysOfWeek: [],
  onceDate: null,
  timeOfDay: '09:00',
  skipIf: 'none',
  link: null,
  channels: ['telegram'],
  enabled: true,
  ...over,
});
const at = (iso: string) => new Date(iso);

describe('zonedInstant', () => {
  it('winter is UTC+1, summer is UTC+2', () => {
    expect(zonedInstant('2031-01-15', '09:00', TZ).toISOString()).toBe(
      '2031-01-15T08:00:00.000Z',
    );
    expect(zonedInstant('2031-07-15', '09:00', TZ).toISOString()).toBe(
      '2031-07-15T07:00:00.000Z',
    );
  });
  it('the day the clocks go forward: before the change is +1, after it is +2', () => {
    expect(zonedInstant('2031-03-30', '01:30', TZ).toISOString()).toBe(
      '2031-03-30T00:30:00.000Z',
    );
    expect(zonedInstant('2031-03-30', '09:00', TZ).toISOString()).toBe(
      '2031-03-30T07:00:00.000Z',
    );
  });
  it('a time that does not exist (02:30 on that day) lands just after the gap, never before', () => {
    const t = zonedInstant('2031-03-30', '02:30', TZ);
    expect(t.getTime()).toBeGreaterThanOrEqual(
      Date.parse('2031-03-30T01:00:00.000Z'),
    );
    expect(t.getTime()).toBeLessThanOrEqual(
      Date.parse('2031-03-30T01:30:00.000Z'),
    );
  });
  it('the day the clocks go back: 09:00 is +1, and an ambiguous 02:30 is the first one', () => {
    expect(zonedInstant('2031-10-26', '09:00', TZ).toISOString()).toBe(
      '2031-10-26T08:00:00.000Z',
    );
    expect(zonedInstant('2031-10-26', '02:30', TZ).toISOString()).toBe(
      '2031-10-26T00:30:00.000Z',
    );
  });
  it('another zone works the same way', () => {
    expect(
      zonedInstant('2031-01-15', '09:00', 'America/New_York').toISOString(),
    ).toBe('2031-01-15T14:00:00.000Z');
  });
});

describe('localDateOf / weekdayOf', () => {
  it('the local date can differ from the UTC date', () => {
    expect(localDateOf(at('2031-06-01T22:30:00Z'), TZ)).toBe('2031-06-02'); // 00:30 local
    expect(localDateOf(at('2031-06-01T21:30:00Z'), TZ)).toBe('2031-06-01'); // 23:30 local
  });
  it('knows the weekday', () => {
    expect(weekdayOf('2031-06-01')).toBe(0); // Sunday
    expect(weekdayOf('2031-06-04')).toBe(3); // Wednesday
  });
});

describe('firesOn', () => {
  it('every day when no weekdays are chosen; only the chosen ones otherwise', () => {
    expect(firesOn(rule(), '2031-06-02')).toBe(true);
    const wed = rule({ daysOfWeek: [3] });
    expect(firesOn(wed, '2031-06-04')).toBe(true);
    expect(firesOn(wed, '2031-06-05')).toBe(false);
  });
  it('a one-off date wins over weekdays, and a disabled rule never fires', () => {
    const once = rule({ onceDate: '2031-06-10', daysOfWeek: [1] });
    expect(firesOn(once, '2031-06-10')).toBe(true);
    expect(firesOn(once, '2031-06-09')).toBe(false); // a Monday, but a one-off
    expect(firesOn(rule({ enabled: false }), '2031-06-02')).toBe(false);
  });
});

describe('dueOccurrences', () => {
  const daily = rule();
  it('is due from the scheduled minute until the grace runs out', () => {
    expect(dueOccurrences(daily, at('2031-01-15T07:59:00Z'), TZ)).toHaveLength(
      0,
    ); // 08:59
    expect(dueOccurrences(daily, at('2031-01-15T08:00:00Z'), TZ)).toHaveLength(
      1,
    ); // 09:00
    expect(dueOccurrences(daily, at('2031-01-15T08:30:00Z'), TZ)).toHaveLength(
      1,
    ); // 09:30
    expect(dueOccurrences(daily, at('2031-01-15T08:31:00Z'), TZ)).toHaveLength(
      0,
    ); // too late
  });
  it('reports the local date and the exact instant it was due', () => {
    const [o] = dueOccurrences(daily, at('2031-01-15T08:05:00Z'), TZ);
    expect(o).toEqual({
      localDate: '2031-01-15',
      scheduledFor: at('2031-01-15T08:00:00Z'),
    });
  });
  it('a late-evening rule is still caught just after local midnight', () => {
    const late = rule({ timeOfDay: '23:50' });
    const [o] = dueOccurrences(late, at('2031-01-15T23:05:00Z'), TZ, 30); // 00:05 on the 16th
    expect(o!.localDate).toBe('2031-01-15');
  });
  it('a weekly rule fires on its day only', () => {
    const wed = rule({ daysOfWeek: [3], timeOfDay: '19:00' });
    expect(dueOccurrences(wed, at('2031-06-04T17:00:00Z'), TZ)).toHaveLength(1); // Wed 19:00 CEST
    expect(dueOccurrences(wed, at('2031-06-05T17:00:00Z'), TZ)).toHaveLength(0); // Thursday
  });
  it('fires at 09:00 local on both sides of a clock change', () => {
    expect(dueOccurrences(daily, at('2031-03-29T08:00:00Z'), TZ)).toHaveLength(
      1,
    ); // 09:00 CET
    expect(dueOccurrences(daily, at('2031-03-30T07:00:00Z'), TZ)).toHaveLength(
      1,
    ); // 09:00 CEST
    expect(dueOccurrences(daily, at('2031-03-30T08:00:00Z'), TZ)).toHaveLength(
      0,
    ); // 10:00 CEST: not 09:00
  });
});

describe('text', () => {
  it('title, message and a link only when the app address is known', () => {
    const r = rule({ message: 'Takes a minute.', link: '/wellness#log-sleep' });
    expect(reminderText(r)).toBe("Log last night's sleep\nTakes a minute.");
    expect(reminderText(r, 'https://agon.example/')).toBe(
      "Log last night's sleep\nTakes a minute.\nhttps://agon.example/wellness#log-sleep",
    );
  });
  it('describes the schedule in words', () => {
    expect(describeSchedule(rule())).toBe('Every day at 09:00');
    expect(
      describeSchedule(rule({ daysOfWeek: [3, 1], timeOfDay: '19:00:00' })),
    ).toBe('Mon, Wed at 19:00');
    expect(
      describeSchedule(rule({ onceDate: '2031-06-10', timeOfDay: '18:00' })),
    ).toBe('2031-06-10 at 18:00');
  });
});

describe('checkReminder', () => {
  const ok = {
    title: 'Weigh in',
    message: '',
    mode: 'weekly' as const,
    days: [3],
    onceDate: '2031-06-10',
    timeOfDay: '19:00',
    channels: ['telegram' as const],
  };
  it('accepts a complete draft', () => {
    expect(checkReminder(ok)).toBeNull();
    expect(checkReminder({ ...ok, mode: 'daily', days: [] })).toBeNull();
    expect(checkReminder({ ...ok, mode: 'once' })).toBeNull();
  });
  it('says what is missing or wrong, with what was received', () => {
    expect(checkReminder({ ...ok, title: '   ' })).toBe(
      'Give the reminder a title.',
    );
    expect(checkReminder({ ...ok, title: 'x'.repeat(121) })).toContain(
      '121 characters',
    );
    expect(checkReminder({ ...ok, message: 'x'.repeat(501) })).toContain(
      '501 characters',
    );
    expect(checkReminder({ ...ok, timeOfDay: '7pm' })).toBe(
      'Time must be HH:MM, got "7pm".',
    );
    expect(checkReminder({ ...ok, timeOfDay: '24:00' })).toContain('"24:00"');
    expect(checkReminder({ ...ok, days: [] })).toBe(
      'Choose at least one day of the week.',
    );
    expect(checkReminder({ ...ok, channels: [] })).toContain(
      'Choose where to be notified',
    );
    expect(checkReminder({ ...ok, mode: 'once', onceDate: '' })).toContain(
      'got ""',
    );
  });
});

describe('sleepLoggedFor (MZY-649)', () => {
  it("counts only a night dated the reminder's own local day", () => {
    expect(sleepLoggedFor('2031-03-10', '2031-03-10')).toBe(true);
    expect(sleepLoggedFor('2031-03-09', '2031-03-10')).toBe(false);
    expect(sleepLoggedFor(null, '2031-03-10')).toBe(false);
    expect(sleepLoggedFor(undefined, '2031-03-10')).toBe(false);
  });
});
