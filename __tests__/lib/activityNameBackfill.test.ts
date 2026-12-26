import {
  parseBackfillArgs,
  parseBackfillCsv,
  suggestBackfillName,
  toBackfillCsv,
  type BackfillCandidate,
} from '@/lib/activityNameBackfill';

const TZ = 'Europe/Berlin';
const cand = (over: Partial<BackfillCandidate>): BackfillCandidate => ({
  type: 'ride',
  id: 'x',
  date: '2026-12-08',
  startedAtMs: Date.parse('2026-12-08T08:50:00Z'), // 09:50 Berlin
  distanceKm: 8.9,
  ...over,
});

describe('suggestBackfillName with intensity', () => {
  const ctx = { hrRest: 60, hrMax: 190, speedHrFit: null };

  it('adds the intensity from the recorded HR between type and distance', () => {
    expect(
      suggestBackfillName(
        cand({ effort: { avgHr: 133, perceivedEffort: null, speedKmh: 16 } }),
        TZ,
        ctx,
      ),
    ).toBe('Tuesday Morning Ride · Easy · 8.9 km');
    expect(
      suggestBackfillName(
        cand({
          type: 'run',
          distanceKm: 16.8,
          effort: { avgHr: 165, perceivedEffort: null, speedKmh: 11 },
        }),
        TZ,
        ctx,
      ),
    ).toBe('Tuesday Long Run · High Tempo · 16.8 km');
  });

  it('still names an activity that has no effort data at all', () => {
    expect(suggestBackfillName(cand({}), TZ, ctx)).toBe(
      'Tuesday Morning Ride · Easy · 8.9 km',
    );
  });
});

describe('suggestBackfillName', () => {
  it('names weekday, part of day (athlete-local), type and distance', () => {
    expect(suggestBackfillName(cand({}), TZ)).toBe(
      'Tuesday Morning Ride · 8.9 km',
    );
    expect(
      suggestBackfillName(
        cand({
          type: 'run',
          date: '2026-12-21',
          startedAtMs: Date.parse('2026-12-21T20:11:00Z'),
          distanceKm: 5.11,
        }),
        TZ,
      ),
    ).toBe('Monday Evening Run · 5.1 km');
  });

  it('flags short outings and long ones', () => {
    expect(suggestBackfillName(cand({ distanceKm: 1.6 }), TZ)).toBe(
      'Tuesday Morning Quick Ride · 1.6 km',
    );
    expect(
      suggestBackfillName(cand({ type: 'run', distanceKm: 2.8 }), TZ),
    ).toBe('Tuesday Morning Short Run · 2.8 km');
    expect(
      suggestBackfillName(cand({ type: 'run', distanceKm: 16.8 }), TZ),
    ).toBe('Tuesday Long Run · 16.8 km');
    expect(
      suggestBackfillName(cand({ type: 'run', distanceKm: 21.1 }), TZ),
    ).toBe('Tuesday Half Marathon Run · 21.1 km');
    expect(
      suggestBackfillName(cand({ type: 'run', distanceKm: 24.4 }), TZ),
    ).toBe('Tuesday Long Run · 24.4 km');
    expect(suggestBackfillName(cand({ distanceKm: 34 }), TZ)).toBe(
      'Tuesday Long Ride · 34.0 km',
    );
  });

  it('falls back to the weekday when there is no start time', () => {
    expect(suggestBackfillName(cand({ startedAtMs: null }), TZ)).toBe(
      'Tuesday Ride · 8.9 km',
    );
  });
});

describe('review CSV', () => {
  it('round-trips names, including commas and quotes', () => {
    const csv = toBackfillCsv([
      {
        type: 'ride',
        id: 'a',
        date: '2026-12-08',
        km: 8.9,
        name: 'Easy, loop',
      },
      {
        type: 'run',
        id: 'b',
        date: '2026-12-09',
        km: 5,
        name: 'The "big" one',
      },
    ]);
    expect(parseBackfillCsv(csv)).toEqual([
      { type: 'ride', id: 'a', name: 'Easy, loop' },
      { type: 'run', id: 'b', name: 'The "big" one' },
    ]);
  });

  it('drops rows with a blank name and rejects a bad header or type', () => {
    const csv = 'type,id,date,km,name\nride,a,2026-12-08,8.9,\n';
    expect(parseBackfillCsv(csv)).toEqual([]);
    expect(() => parseBackfillCsv('id,name\n')).toThrow(/header/);
    expect(() =>
      parseBackfillCsv('type,id,date,km,name\nbike,a,d,1,n\n'),
    ).toThrow(/bad type/);
  });
});

describe('parseBackfillArgs', () => {
  it('is a dry run by default', () => {
    expect(parseBackfillArgs([])).toEqual({ write: false, refresh: false });
  });
  it('reads --write, --csv and --apply-csv', () => {
    expect(
      parseBackfillArgs(['--write', '--csv=a.csv', '--apply-csv=b.csv']),
    ).toEqual({
      write: true,
      refresh: false,
      csvOut: 'a.csv',
      applyCsv: 'b.csv',
    });
  });
  it('reads --refresh but not together with the CSV modes', () => {
    expect(parseBackfillArgs(['--refresh', '--write'])).toEqual({
      write: true,
      refresh: true,
    });
    expect(() => parseBackfillArgs(['--refresh', '--csv=a.csv'])).toThrow(
      /cannot be combined/,
    );
  });
  it('rejects unknown or empty options', () => {
    expect(() => parseBackfillArgs(['--force'])).toThrow(/unknown/);
    expect(() => parseBackfillArgs(['--csv='])).toThrow(/path/);
  });
});
