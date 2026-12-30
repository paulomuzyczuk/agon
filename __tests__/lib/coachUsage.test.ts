import { formatTokens, totalInput } from '@/lib/coachUsage';

describe('formatTokens', () => {
  it.each([
    [0, '0'],
    [812, '812'],
    [1000, '1k'],
    [12_345, '12.3k'],
    [123_456, '123k'],
    [1_200_000, '1.2M'],
  ])('%i -> %s', (n, out) => expect(formatTokens(n)).toBe(out));
});

describe('totalInput', () => {
  it('adds fresh input and both cache counts', () => {
    expect(
      totalInput({
        inputTokens: 1,
        outputTokens: 99,
        cacheReadTokens: 20,
        cacheCreationTokens: 300,
      }),
    ).toBe(321);
  });
});
