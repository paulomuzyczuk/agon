import {
  computeNap,
  computeNight,
  fmtHoursMin,
  type LocalInstant,
} from '@/lib/sleepEntry';
import { manualSleepRows } from '@/lib/sync/entryRows';
import { SYNC_TABLES } from '@/lib/sync/schema';

// Fixed UTC+1 "local time" so the tests do not depend on the machine's zone.
const plusOne: LocalInstant = (y, mo, d, h, mi) =>
  new Date(Date.UTC(y, mo - 1, d, h - 1, mi));

describe('computeNight (MZY-652)', () => {
  it('02:00 to 09:00 on the same date is a 7 h night', () => {
    const r = computeNight(
      { date: '2031-06-02', bed: '02:00', wake: '09:00' },
      plusOne,
    );
    expect(r).toEqual({
      night: {
        startAt: '2031-06-02T01:00:00.000Z',
        endAt: '2031-06-02T08:00:00.000Z',
        timeInBed: 420,
        minutesAsleep: 420,
        minutesAwake: 0,
      },
    });
  });
  it('a bed time later than the wake time means the night began the evening before', () => {
    const r = computeNight(
      { date: '2031-06-02', bed: '23:30', wake: '07:00' },
      plusOne,
    );
    expect(r).toMatchObject({
      night: {
        startAt: '2031-06-01T22:30:00.000Z',
        timeInBed: 450,
        minutesAsleep: 450,
      },
    });
  });
  it('awake minutes come off the sleep, not the time in bed', () => {
    expect(
      computeNight(
        { date: '2031-06-02', bed: '23:00', wake: '07:00', awakeMinutes: 30 },
        plusOne,
      ),
    ).toMatchObject({
      night: { timeInBed: 480, minutesAsleep: 450, minutesAwake: 30 },
    });
  });
  it('a night across the end of a month and a year works', () => {
    expect(
      computeNight(
        { date: '2031-01-01', bed: '23:00', wake: '06:00' },
        plusOne,
      ),
    ).toMatchObject({
      night: { startAt: '2030-12-31T22:00:00.000Z', timeInBed: 420 },
    });
  });
  it('uses real instants, so a clock change inside the night shortens it', () => {
    // A spring-forward night: local 01:00 is UTC+1, local 04:00 is UTC+2, so 02:00 to 03:00 vanishes.
    const springForward: LocalInstant = (y, mo, d, h, mi) =>
      new Date(Date.UTC(y, mo - 1, d, h - (h >= 3 ? 2 : 1), mi));
    const r = computeNight(
      { date: '2031-03-30', bed: '01:00', wake: '04:00' },
      springForward,
    );
    expect(r).toMatchObject({ night: { timeInBed: 120 } });
  });
  it('rejects bad input with a message that says what was received', () => {
    expect(
      computeNight({ date: '2/6/31', bed: '02:00', wake: '09:00' }),
    ).toEqual({ error: expect.stringContaining('"2/6/31"') });
    expect(
      computeNight({ date: '2031-06-02', bed: '2am', wake: '09:00' }),
    ).toEqual({ error: expect.stringContaining('"2am"') });
    expect(
      computeNight({ date: '2031-06-02', bed: '25:00', wake: '09:00' }),
    ).toEqual({ error: expect.stringContaining('Bed time') });
    expect(
      computeNight(
        { date: '2031-06-02', bed: '07:00', wake: '07:00' },
        plusOne,
      ),
    ).toEqual({ error: 'Bed time and wake time are the same.' });
  });
  it('rejects a night over 16 hours and awake minutes that fill the night', () => {
    expect(
      computeNight(
        { date: '2031-06-02', bed: '12:00', wake: '11:59' },
        plusOne,
      ),
    ).toEqual({ error: expect.stringContaining('at most 16 h') });
    expect(
      computeNight(
        { date: '2031-06-02', bed: '02:00', wake: '09:00', awakeMinutes: 420 },
        plusOne,
      ),
    ).toEqual({ error: expect.stringContaining('0 to 419') });
    expect(
      computeNight(
        { date: '2031-06-02', bed: '02:00', wake: '09:00', awakeMinutes: -5 },
        plusOne,
      ),
    ).toEqual({ error: expect.stringContaining('-5') });
    expect(
      computeNight(
        { date: '2031-06-02', bed: '02:00', wake: '09:00', awakeMinutes: 1.5 },
        plusOne,
      ),
    ).toEqual({ error: expect.stringContaining('1.5') });
  });
});

describe('fmtHoursMin', () => {
  it('pads the minutes', () => {
    expect(fmtHoursMin(420)).toBe('7 h 00 min');
    expect(fmtHoursMin(452)).toBe('7 h 32 min');
    expect(fmtHoursMin(45)).toBe('0 h 45 min');
  });
});

describe('manualSleepRows', () => {
  const night = {
    startAt: '2031-06-02T01:00:00.000Z',
    endAt: '2031-06-02T08:00:00.000Z',
    timeInBed: 420,
    minutesAsleep: 420,
    minutesAwake: 0,
  };
  it('builds one row that passes the sync whitelist, as a manual main sleep', () => {
    const rows = manualSleepRows(
      { date: '2031-06-02', night, notes: 'zz-note' },
      () => 'new-id',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.table).toBe('sleep_sessions');
    expect(rows[0]!.id).toBe('new-id');
    const fields = SYNC_TABLES.sleep_sessions.fields as Record<
      string,
      { safeParse(v: unknown): { success: boolean } }
    >;
    for (const [k, v] of Object.entries(rows[0]!.values)) {
      expect(`${k}:${fields[k]?.safeParse(v).success}`).toBe(`${k}:true`);
    }
    expect(rows[0]!.values).toMatchObject({
      source: 'manual',
      is_main_sleep: true,
      deleted_at: null,
    });
  });
  it("writes to the existing night's id so one date never holds two manual nights", () => {
    const rows = manualSleepRows(
      { date: '2031-06-02', night, existingId: 'old-id' },
      () => 'new-id',
    );
    expect(rows[0]!.id).toBe('old-id');
  });
  it('a nap is not a main sleep and always gets a fresh id, even when a night exists for the date', () => {
    let n = 0;
    const rows = manualSleepRows(
      { date: '2031-06-02', night, kind: 'nap', existingId: 'night-id' },
      () => `nap-${++n}`,
    );
    expect(rows[0]!.id).toBe('nap-1');
    expect(rows[0]!.values).toMatchObject({
      source: 'manual',
      is_main_sleep: false,
    });
    const again = manualSleepRows(
      { date: '2031-06-02', night, kind: 'nap' },
      () => `nap-${++n}`,
    );
    expect(again[0]!.id).toBe('nap-2');
  });
  it('the whitelist refuses a device-written ingested source', () => {
    const { source } = SYNC_TABLES.sleep_sessions.fields;
    expect(source.safeParse('manual').success).toBe(true);
    expect(source.safeParse('google_health').success).toBe(false);
    expect(source.safeParse('fitbit').success).toBe(false);
  });
});

describe('computeNap (MZY-653)', () => {
  it('a 30 minute nap in the afternoon', () => {
    expect(
      computeNap({ date: '2031-06-02', start: '14:00', end: '14:30' }, plusOne),
    ).toEqual({
      night: {
        startAt: '2031-06-02T13:00:00.000Z',
        endAt: '2031-06-02T13:30:00.000Z',
        timeInBed: 30,
        minutesAsleep: 30,
        minutesAwake: 0,
      },
    });
  });
  it('a nap cannot cross midnight: an end before the start points to a night', () => {
    const r = computeNap(
      { date: '2031-06-02', start: '23:30', end: '00:30' },
      plusOne,
    );
    expect(r).toEqual({
      error: expect.stringContaining('Log a night instead'),
    });
    expect(JSON.stringify(r)).toContain('00:30 is before 23:30');
  });
  it('is at most 4 hours; exactly 4 is fine', () => {
    expect(
      computeNap({ date: '2031-06-02', start: '13:00', end: '17:00' }, plusOne),
    ).toMatchObject({ night: { timeInBed: 240 } });
    expect(
      computeNap({ date: '2031-06-02', start: '13:00', end: '17:01' }, plusOne),
    ).toEqual({ error: expect.stringContaining('at most 4 h') });
  });
  it('names the fields in its own words and says what it received', () => {
    expect(
      computeNap({ date: '2031-06-02', start: '2pm', end: '14:30' }),
    ).toEqual({ error: 'Start time must be HH:MM, got "2pm".' });
    expect(
      computeNap({ date: '2031-06-02', start: '14:00', end: '14:00' }),
    ).toEqual({ error: 'Start time and end time are the same.' });
  });
});
