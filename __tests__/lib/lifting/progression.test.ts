import { nextHint, type WorkingSet } from '@/lib/lifting/progression';

const sets = (
  weight: number,
  reps: number[],
  rpe: number | null = 8,
): WorkingSet[] => reps.map((r) => ({ weightKg: weight, reps: r, rpe }));
const range = { repMin: 6, repMax: 8, incrementKg: 2.5 };

describe('double progression', () => {
  it('has no hint without history', () => {
    expect(nextHint({ history: [], ...range })).toBeNull();
    expect(nextHint({ history: [[]], ...range })).toBeNull();
  });

  it('adds weight and restarts the range when every set hit the top at RPE <= 9', () => {
    expect(
      nextHint({ history: [sets(60, [8, 8, 8, 8], 9)], ...range }),
    ).toEqual({
      weightKg: 62.5,
      reps: 6,
      reason: 'reached_top',
    });
  });

  it('treats a missing RPE as fine', () => {
    expect(
      nextHint({ history: [sets(60, [8, 8], null)], ...range })?.reason,
    ).toBe('reached_top');
  });

  it('keeps the weight and targets one more rep otherwise', () => {
    expect(nextHint({ history: [sets(60, [8, 7, 6, 6])], ...range })).toEqual({
      weightKg: 60,
      reps: 7,
      reason: 'add_rep',
    });
  });

  it('never targets beyond the top of the range', () => {
    expect(nextHint({ history: [sets(60, [8, 8, 7])], ...range })?.reps).toBe(
      8,
    );
  });

  it('does not add weight when the top was reached at RPE 10', () => {
    expect(nextHint({ history: [sets(60, [8, 8, 8], 10)], ...range })).toEqual({
      weightKg: 60,
      reps: 8,
      reason: 'hold_hard',
    });
  });

  it('backs off when a set was under the minimum in two sessions in a row', () => {
    expect(
      nextHint({ history: [sets(60, [6, 5]), sets(60, [6, 4])], ...range }),
    ).toEqual({ weightKg: 57.5, reps: 6, reason: 'below_min_twice' });
  });

  it('does not back off after a single bad session', () => {
    expect(
      nextHint({ history: [sets(60, [6, 5]), sets(60, [8, 8])], ...range })
        ?.reason,
    ).toBe('add_rep');
  });

  it('judges only the sets at the working weight, not lighter back-off sets', () => {
    const last = [...sets(60, [8, 8]), ...sets(40, [5])];
    expect(nextHint({ history: [last], ...range })?.reason).toBe('reached_top');
  });

  it('rounds to 0.5 kg and never goes below zero', () => {
    expect(
      nextHint({
        history: [sets(20.2, [8, 8])],
        repMin: 6,
        repMax: 8,
        incrementKg: 1,
      })?.weightKg,
    ).toBe(21);
    expect(
      nextHint({
        history: [sets(1, [4]), sets(1, [4])],
        repMin: 6,
        repMax: 8,
        incrementKg: 2.5,
      })?.weightKg,
    ).toBe(0);
  });

  it('progresses reps only when there is no weight step (bodyweight)', () => {
    expect(
      nextHint({
        history: [sets(0, [8, 8, 8])],
        repMin: 6,
        repMax: 8,
        incrementKg: null,
      }),
    ).toEqual({ weightKg: 0, reps: 8, reason: 'hold_hard' });
  });
});
