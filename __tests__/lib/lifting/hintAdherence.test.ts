import {
  classifyAdherence,
  summarizeAdherence,
} from '@/lib/lifting/hintAdherence';

const set = (
  weightKg: number | null,
  reps: number | null,
  hw: number | null = 60,
  hr: number | null = 8,
) => ({
  weightKg,
  reps,
  hintWeightKg: hw,
  hintReps: hr,
});

describe('hint adherence', () => {
  it('followed: at least the hinted weight and reps', () => {
    expect(classifyAdherence(set(60, 8))).toBe('followed');
    expect(classifyAdherence(set(62.5, 9))).toBe('followed');
  });
  it('lower: under the hinted weight, or the weight with fewer reps', () => {
    expect(classifyAdherence(set(57.5, 8))).toBe('lower');
    expect(classifyAdherence(set(60, 6))).toBe('lower');
    expect(classifyAdherence(set(55, 12))).toBe('lower');
  });
  it('higher: heavier than the hint but short of the reps', () => {
    expect(classifyAdherence(set(65, 5))).toBe('higher');
  });
  it('no_hint: no hint stored, or nothing logged to compare (timed set)', () => {
    expect(classifyAdherence(set(60, 8, null, null))).toBe('no_hint');
    expect(classifyAdherence(set(null, null))).toBe('no_hint');
  });
  it('summarizes followed over hinted sets, ignoring sets without a hint', () => {
    expect(
      summarizeAdherence([set(60, 8), set(57.5, 8), set(60, 8, null, null)]),
    ).toEqual({ followed: 1, hinted: 2 });
  });
});
