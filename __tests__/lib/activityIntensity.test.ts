import {
  intensityFromHrReserve,
  intensityFromPerceivedEffort,
  suggestIntensity,
  type IntensityContext,
} from '@/lib/activityIntensity';

const ctx: IntensityContext = {
  hrRest: 60,
  hrMax: 190, // reserve 130 bpm
  speedHrFit: { slope: 3, intercept: 85 },
};

describe('intensityFromHrReserve', () => {
  it.each([
    [0.3, 'Recovery'],
    [0.5, 'Easy'], // band edges belong to the higher band
    [0.64, 'Easy'],
    [0.7, 'Low Tempo'],
    [0.8, 'High Tempo'],
    [0.9, 'Threshold'],
    [0.95, 'Max Effort'],
  ])('%s → %s', (fraction, label) => {
    expect(intensityFromHrReserve(fraction)).toBe(label);
  });
});

describe('intensityFromPerceivedEffort', () => {
  it.each([
    [1, 'Recovery'],
    [3, 'Easy'],
    [5, 'Low Tempo'],
    [7, 'High Tempo'],
    [8, 'Threshold'],
    [10, 'Max Effort'],
  ])('RPE %s → %s', (rpe, label) => {
    expect(intensityFromPerceivedEffort(rpe)).toBe(label);
  });
});

describe('suggestIntensity', () => {
  const none = { avgHr: null, perceivedEffort: null, speedKmh: null };

  it('prefers the measured average HR', () => {
    // (150-60)/130 = 0.69 → Low Tempo, even with a contradicting RPE
    expect(
      suggestIntensity({ avgHr: 150, perceivedEffort: 2, speedKmh: 10 }, ctx),
    ).toBe('Low Tempo');
  });

  it('uses perceived effort when there is no HR', () => {
    expect(
      suggestIntensity({ ...none, perceivedEffort: 8, speedKmh: 10 }, ctx),
    ).toBe('Threshold');
  });

  it('estimates HR from speed when it has neither', () => {
    // 85 + 3·16 = 133 bpm → (133-60)/130 = 0.56 → Easy
    expect(suggestIntensity({ ...none, speedKmh: 16 }, ctx)).toBe('Easy');
    // 85 + 3·28 = 169 bpm → 0.84 → High Tempo
    expect(suggestIntensity({ ...none, speedKmh: 28 }, ctx)).toBe('High Tempo');
  });

  it('still answers when there is nothing to infer from', () => {
    expect(suggestIntensity(none, { ...ctx, speedHrFit: null })).toBe('Easy');
    expect(
      suggestIntensity({ ...none, speedKmh: 16 }, { ...ctx, speedHrFit: null }),
    ).toBe('Easy');
  });

  it('ignores a zero HR rather than scoring it as recovery', () => {
    expect(
      suggestIntensity({ ...none, avgHr: 0, perceivedEffort: 9 }, ctx),
    ).toBe('Threshold');
  });
});
