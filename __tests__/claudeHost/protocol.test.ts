import {
  completeReplySchema,
  tokenUsageSchema,
  TOKEN_CEILING,
} from '@/services/claudeHost/protocol';

// MZY-764: the host service's reply gains token counts, numbers only. A process-boundary
// change, so the schema is pinned: anything that is not a plain count is refused.

const usage = {
  inputTokens: 10,
  outputTokens: 20,
  cacheReadTokens: 30,
  cacheCreationTokens: 40,
};

describe('completeReplySchema usage', () => {
  it('accepts a reply with or without usage', () => {
    expect(completeReplySchema.parse({ ok: true, result: 'x', usage })).toEqual(
      { ok: true, result: 'x', usage },
    );
    expect(completeReplySchema.parse({ ok: true, result: 'x' })).toEqual({
      ok: true,
      result: 'x',
    });
  });
  it.each([
    ['a string count', { ...usage, inputTokens: '10' }],
    ['a negative count', { ...usage, outputTokens: -1 }],
    ['a fractional count', { ...usage, cacheReadTokens: 1.5 }],
    ['NaN', { ...usage, cacheCreationTokens: Number.NaN }],
    ['an absurd count', { ...usage, inputTokens: TOKEN_CEILING + 1 }],
    ['a missing field', { inputTokens: 1, outputTokens: 2 }],
    ['an unknown field (a cost, a note)', { ...usage, costUsd: 0.4 }],
    ['text in place of the block', 'ten tokens'],
  ])('rejects %s', (_label, bad) => {
    expect(
      completeReplySchema.safeParse({ ok: true, result: 'x', usage: bad })
        .success,
    ).toBe(false);
  });
  it('has no usage on a failure reply: the schema drops nothing in, and adds nothing', () => {
    const out = completeReplySchema.parse({
      ok: false,
      kind: 'failed',
      message: 'm',
      usage,
    });
    expect(out).not.toHaveProperty('usage');
  });
  it('exposes the same strict shape on its own', () => {
    expect(tokenUsageSchema.safeParse({ ...usage, extra: 1 }).success).toBe(
      false,
    );
  });
});
