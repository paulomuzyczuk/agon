import {
  computeReadiness,
  type DayValue,
  type ReadinessInputs,
} from '@/lib/readiness';

// Fictional series, far-future dates. v0 is provisional (see the module header);
// these tests pin what it does, not that it is right.
const TODAY = '2031-06-30';
const day = (n: number) =>
  new Date(Date.UTC(2031, 5, 30 - n)).toISOString().slice(0, 10);
/** 28 prior days around `mean`, alternating +-`spread`, then today's `now`. */
const series = (
  mean: number,
  spread: number,
  now: number | null,
  daysBack = 28,
): DayValue[] => {
  const out: DayValue[] = [];
  for (let i = 1; i <= daysBack; i++)
    out.push({ date: day(i), value: mean + (i % 2 ? spread : -spread) });
  if (now !== null) out.push({ date: day(0), value: now });
  return out;
};
const usual = (over: Partial<ReadinessInputs> = {}): ReadinessInputs => ({
  today: TODAY,
  sleepMinutes: series(450, 30, 450),
  hrv: series(60, 5, 60),
  restingHr: series(52, 2, 52),
  tsb: { date: TODAY, value: 0 },
  ...over,
});

describe('computeReadiness v0', () => {
  it('an ordinary day is 50, "fair", from all four inputs', () => {
    const r = computeReadiness(usual());
    expect(r.version).toBe('v0');
    expect(r.score).toBe(50);
    expect(r.band).toBe('fair');
    expect(r.components.map((c) => c.key).sort()).toEqual([
      'form',
      'hrv',
      'rhr',
      'sleep',
    ]);
    expect(r.missing).toEqual([]);
  });
  it('better than usual on every input scores high, worse scores low, and it stays within 0-100', () => {
    const good = computeReadiness(
      usual({
        sleepMinutes: series(450, 30, 540),
        hrv: series(60, 5, 75),
        restingHr: series(52, 2, 46),
        tsb: { date: TODAY, value: 20 },
      }),
    );
    expect(good.score).toBe(100);
    expect(good.band).toBe('good');
    const bad = computeReadiness(
      usual({
        sleepMinutes: series(450, 30, 270),
        hrv: series(60, 5, 40),
        restingHr: series(52, 2, 60),
        tsb: { date: TODAY, value: -30 },
      }),
    );
    expect(bad.score).toBe(0);
    expect(bad.band).toBe('low');
  });
  it('resting heart rate is better when LOWER, sleep and HRV better when higher', () => {
    const lowRhr = computeReadiness(
      usual({ restingHr: series(52, 2, 48) }),
    ).components.find((c) => c.key === 'rhr')!;
    const highRhr = computeReadiness(
      usual({ restingHr: series(52, 2, 58) }),
    ).components.find((c) => c.key === 'rhr')!;
    expect(lowRhr.z).toBeGreaterThan(0);
    expect(highRhr.z).toBeLessThan(0);
    expect(
      computeReadiness(usual({ hrv: series(60, 5, 70) })).components.find(
        (c) => c.key === 'hrv',
      )!.z,
    ).toBeGreaterThan(0);
  });
  it('one input moving moves the score by its weight, not more', () => {
    const base = computeReadiness(usual()).score!;
    const hrvDown = computeReadiness(usual({ hrv: series(60, 5, 50) })).score!; // z about -2 on weight .35
    const sleepDown = computeReadiness(
      usual({ sleepMinutes: series(450, 30, 390) }),
    ).score!; // z about -2 on weight .25
    expect(base - hrvDown).toBeGreaterThan(base - sleepDown);
    expect(base - hrvDown).toBeLessThanOrEqual(18);
  });
  it('leaves out an input with nothing in the last 2 days, says why, and re-balances', () => {
    const r = computeReadiness(
      usual({ hrv: series(60, 5, null).filter((p) => p.date < day(2)) }),
    );
    expect(r.components.map((c) => c.key)).not.toContain('hrv');
    expect(r.missing.join(' ')).toContain(
      'HRV: nothing logged in the last 2 days',
    );
    expect(r.score).not.toBeNull();
  });
  it("yesterday's value still counts as last night's; two days old does not", () => {
    const yesterday = computeReadiness(
      usual({
        sleepMinutes: series(450, 30, null).map((p) =>
          p.date === day(1) ? { ...p, value: 400 } : p,
        ),
      }),
    );
    expect(yesterday.components.map((c) => c.key)).toContain('sleep');
    const stale = computeReadiness(
      usual({
        sleepMinutes: series(450, 30, null).filter((p) => p.date !== day(1)),
      }),
    );
    expect(stale.components.map((c) => c.key)).not.toContain('sleep');
    expect(stale.missing.join(' ')).toContain(
      'Sleep: nothing logged in the last 2 days',
    );
  });
  it('needs 7 days of history to compare with', () => {
    const r = computeReadiness(
      usual({ hrv: series(60, 5, 60, 5), restingHr: series(52, 2, 52, 5) }),
    );
    expect(r.missing.join(' ')).toContain('fewer than 7 days');
    expect(r.components.map((c) => c.key).sort()).toEqual(['form', 'sleep']);
  });
  it('fewer than two inputs gives no score at all, never a guess', () => {
    const r = computeReadiness({
      today: TODAY,
      sleepMinutes: series(450, 30, 450),
      hrv: [],
      restingHr: [],
      tsb: null,
    });
    expect(r.score).toBeNull();
    expect(r.band).toBeNull();
    expect(r.missing.length).toBe(3);
  });
  it("a very steady athlete's tiny wobble is not read as a big change (spread floor)", () => {
    const flat: DayValue[] = Array.from({ length: 28 }, (_, i) => ({
      date: day(i + 1),
      value: 52,
    }));
    const r = computeReadiness(
      usual({ restingHr: [...flat, { date: day(0), value: 53 }] }),
    );
    const rhr = r.components.find((c) => c.key === 'rhr')!;
    expect(Math.abs(rhr.z)).toBeLessThanOrEqual(2);
    expect(rhr.z).toBeCloseTo(-0.48, 1); // 1 bpm over a 4% floor of 52
  });
  it('a reading dated after today is ignored', () => {
    const r = computeReadiness(
      usual({ tsb: { date: '2031-07-05', value: 25 } }),
    );
    expect(r.components.map((c) => c.key)).not.toContain('form');
  });
});
