import {
  buildHistory,
  fmtDuration,
  fmtSignedDuration,
  mondayOf,
  weekStarts,
  type SnapshotRow,
} from '@/lib/racePredictionHistory';

describe('mondayOf', () => {
  it('maps any day of an ISO week to its Monday', () => {
    expect(mondayOf('2031-03-03')).toBe('2031-03-03'); // a Monday
    expect(mondayOf('2031-03-05')).toBe('2031-03-03'); // Wednesday
    expect(mondayOf('2031-03-09')).toBe('2031-03-03'); // Sunday belongs to the week before
    expect(mondayOf('2031-03-10')).toBe('2031-03-10');
  });
  it('crosses month and year boundaries', () => {
    expect(mondayOf('2031-01-01')).toBe('2030-12-30'); // Wednesday
    expect(mondayOf('2032-03-01')).toBe('2032-03-01'); // leap year, a Monday
    expect(mondayOf('2032-02-29')).toBe('2032-02-23');
  });
  it('rejects a bad date', () => {
    expect(() => mondayOf('not-a-date')).toThrow(/invalid date/);
  });
});

describe('weekStarts', () => {
  it('lists every Monday from the first week to the last, inclusive', () => {
    expect(weekStarts('2031-03-05', '2031-03-24')).toEqual([
      '2031-03-03',
      '2031-03-10',
      '2031-03-17',
      '2031-03-24',
    ]);
    expect(weekStarts('2031-03-05', '2031-03-06')).toEqual(['2031-03-03']);
  });
});

const row = (
  date: string,
  label: string,
  distanceM: number,
  predictedS: number,
  extra: Partial<SnapshotRow> = {},
): SnapshotRow => ({
  snapshotDate: date,
  label,
  distanceM,
  predictedS,
  lowS: predictedS - 60,
  highS: predictedS + 60,
  extrapolated: false,
  reconstructed: false,
  ...extra,
});

describe('buildHistory', () => {
  const rows = [
    row('2031-03-03', '10K', 10000, 3100),
    row('2031-03-10', '10K', 10000, 3080),
    row('2031-03-17', '10K', 10000, 3070),
    row('2031-03-24', '10K', 10000, 3050),
    row('2031-03-31', '10K', 10000, 3000, { reconstructed: true }),
    row('2031-03-31', '5K', 5000, 1400),
  ];
  const [five, ten] = buildHistory(rows);

  it('makes one series per distance, shortest first, points oldest first', () => {
    expect(five!.label).toBe('5K');
    expect(ten!.label).toBe('10K');
    expect(ten!.points.map((p) => p.date)).toEqual([
      '2031-03-03',
      '2031-03-10',
      '2031-03-17',
      '2031-03-24',
      '2031-03-31',
    ]);
    expect(ten!.latest.predictedS).toBe(3000);
  });
  it('computes the change against exactly one and four weeks earlier (negative = faster)', () => {
    expect(ten!.changeVsLastWeekS).toBe(3000 - 3050);
    expect(ten!.changeVs4WeeksS).toBe(3000 - 3100);
  });
  it('gives null when there is no snapshot that exact number of weeks back', () => {
    expect(five!.changeVsLastWeekS).toBeNull();
    const gap = buildHistory([
      row('2031-03-03', '5K', 5000, 1400),
      row('2031-03-17', '5K', 5000, 1390),
    ])[0]!;
    expect(gap.changeVsLastWeekS).toBeNull(); // the week between is missing
  });
  it('carries the reconstructed flag and the extrapolated flag of the newest row', () => {
    expect(ten!.points[4]!.reconstructed).toBe(true);
    expect(
      buildHistory([
        row('2031-03-03', '100K', 100000, 40000, { extrapolated: true }),
      ])[0]!.extrapolated,
    ).toBe(true);
  });
  it('is empty for no rows', () => {
    expect(buildHistory([])).toEqual([]);
  });
});

describe('formatting', () => {
  it('formats durations and signed changes', () => {
    expect(fmtDuration(3015)).toBe('50:15');
    expect(fmtDuration(8224)).toBe('2:17:04');
    expect(fmtSignedDuration(-125)).toBe('-2:05');
    expect(fmtSignedDuration(40)).toBe('+0:40');
    expect(fmtSignedDuration(0)).toBe('0:00');
    expect(fmtSignedDuration(-3725)).toBe('-1:02:05');
  });
});
