import {
  isEstimatedComment,
  planSheetHr,
  type FillableRun,
  type SheetRow,
} from '@/lib/sheetHrImport';

const row = (over: Partial<SheetRow>): SheetRow => ({
  date: '2026-01-04',
  distanceKm: 8.1,
  avgHr: 148,
  comment: null,
  ...over,
});
const run = (over: Partial<FillableRun>): FillableRun => ({
  id: 'r1',
  date: '2026-01-04',
  distanceKm: 8.1,
  ...over,
});

describe('planSheetHr', () => {
  it('fills the run of that date with the nearest distance', () => {
    const plans = planSheetHr(
      [row({ distanceKm: 5.2 })],
      [
        run({ id: 'long', distanceKm: 8.1 }),
        run({ id: 'short', distanceKm: 5.19 }),
      ],
    );
    expect(plans[0]).toMatchObject({ action: 'fill', runId: 'short' });
  });

  it('claims a run once: two sheet rows cannot fill the same run', () => {
    const plans = planSheetHr(
      [row({ avgHr: 150 }), row({ avgHr: 160 })],
      [run({})],
    );
    expect(plans.map((p) => p.action)).toEqual(['fill', 'no_match']);
  });

  it('never guesses: no HR in the sheet, or no run within tolerance', () => {
    expect(planSheetHr([row({ avgHr: null })], [run({})])[0]!.action).toBe(
      'skip_no_hr',
    );
    expect(planSheetHr([row({})], [run({ distanceKm: 8.5 })])[0]!.action).toBe(
      'no_match',
    );
    expect(
      planSheetHr([row({})], [run({ date: '2026-01-09' })])[0]!.action,
    ).toBe('no_match');
  });

  it('accepts the adjacent day only for a near-exact distance', () => {
    const next = run({ date: '2026-01-05' });
    expect(planSheetHr([row({})], [next])[0]).toMatchObject({
      action: 'fill',
      runId: 'r1',
    });
    expect(
      planSheetHr([row({})], [{ ...next, distanceKm: 8.2 }])[0]!.action,
    ).toBe('no_match');
  });

  it('flags a value the sheet itself calls an estimate', () => {
    expect(
      isEstimatedComment('HR monitor failing so the value was estimated'),
    ).toBe(true);
    expect(isEstimatedComment('lots of ice')).toBe(false);
    expect(isEstimatedComment(null)).toBe(false);
    expect(
      planSheetHr([row({ comment: 'Average HR is estimated' })], [run({})])[0]!
        .estimated,
    ).toBe(true);
  });
});
