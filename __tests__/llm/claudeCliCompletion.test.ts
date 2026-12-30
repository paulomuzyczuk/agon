import { z } from 'zod';
import {
  ClaudeCliCompletionClient,
  ClaudeHostError,
  ClaudeUsageLimitError,
  type ClaudeHostCaller,
} from '@/services/llm/adapters/claudeCliCompletion';
import { parseBodyPrompt } from '@/services/llm/prompts';

// The host service is replaced by an injected caller, so this covers the adapter
// logic (request shape, JSON extraction, schema validation, failure mapping) with no
// network, no `claude` process and no credits.

const schema = z.object({ weight_kg: z.number().nullable() });
const config = { provider: 'claude-cli', model: 'haiku' };
const ok = (result: string) => ({ ok: true as const, result });

describe('ClaudeCliCompletionClient usage (MZY-764)', () => {
  const counts = {
    inputTokens: 5,
    outputTokens: 6,
    cacheReadTokens: 7,
    cacheCreationTokens: 8,
  };
  it('hands the reported counts to onUsage', async () => {
    const seen: unknown[] = [];
    const call: ClaudeHostCaller = async () => ({
      ...ok('{"weight_kg": 70}'),
      usage: counts,
    });
    await new ClaudeCliCompletionClient(config, call).complete({
      prompt: parseBodyPrompt,
      input: 'x',
      schema,
      onUsage: (u) => seen.push(u),
    });
    expect(seen).toEqual([counts]);
  });
  it('does not call onUsage when the service reported none', async () => {
    const onUsage = jest.fn();
    const call: ClaudeHostCaller = async () => ok('{"weight_kg": 70}');
    await new ClaudeCliCompletionClient(config, call).complete({
      prompt: parseBodyPrompt,
      input: 'x',
      schema,
      onUsage,
    });
    expect(onUsage).not.toHaveBeenCalled();
  });
  it('reports the counts even when the answer then fails our schema (the tokens were used)', async () => {
    const onUsage = jest.fn();
    const call: ClaudeHostCaller = async () => ({
      ...ok('{"weight_kg": "heavy"}'),
      usage: counts,
    });
    await expect(
      new ClaudeCliCompletionClient(config, call).complete({
        prompt: parseBodyPrompt,
        input: 'x',
        schema,
        onUsage,
      }),
    ).rejects.toThrow();
    expect(onUsage).toHaveBeenCalledWith(counts);
  });
  it('reports nothing for a failure reply', async () => {
    const onUsage = jest.fn();
    const call: ClaudeHostCaller = async () => ({
      ok: false as const,
      kind: 'failed' as const,
      message: 'm',
    });
    await expect(
      new ClaudeCliCompletionClient(config, call).complete({
        prompt: parseBodyPrompt,
        input: 'x',
        schema,
        onUsage,
      }),
    ).rejects.toThrow();
    expect(onUsage).not.toHaveBeenCalled();
  });
});

describe('ClaudeCliCompletionClient', () => {
  it('sends only model, system and user, and validates the result JSON', async () => {
    let seen: unknown = null;
    const call: ClaudeHostCaller = async (req) => {
      seen = req;
      return ok('{"weight_kg": 75.2}');
    };
    const out = await new ClaudeCliCompletionClient(config, call).complete({
      prompt: parseBodyPrompt,
      input: 'weighed 75.2 kilos',
      schema,
    });
    expect(out.weight_kg).toBe(75.2);
    expect(Object.keys(seen as object).sort()).toEqual([
      'model',
      'system',
      'user',
    ]);
    expect(seen).toMatchObject({
      model: 'haiku',
      system: parseBodyPrompt.system,
    });
    expect((seen as { user: string }).user).toContain('weighed 75.2 kilos');
  });

  it('extracts JSON even when the reply wraps it in prose', async () => {
    const call: ClaudeHostCaller = async () =>
      ok('Here you go: {"weight_kg": 74} done.');
    const out = await new ClaudeCliCompletionClient(config, call).complete({
      prompt: parseBodyPrompt,
      input: 'x',
      schema,
    });
    expect(out.weight_kg).toBe(74);
  });

  it('rejects a result that violates the caller schema', async () => {
    const call: ClaudeHostCaller = async () => ok('{"weight_kg": "heavy"}');
    await expect(
      new ClaudeCliCompletionClient(config, call).complete({
        prompt: parseBodyPrompt,
        input: 'x',
        schema,
      }),
    ).rejects.toThrow();
  });

  it('shows the usage limit with its reset time, once, and never retries', async () => {
    const call = jest.fn<ReturnType<ClaudeHostCaller>, []>(async () => ({
      ok: false,
      kind: 'usage_limit',
      message: 'x',
      resetsAt: 1798804800,
    }));
    const p = new ClaudeCliCompletionClient(config, call).complete({
      prompt: parseBodyPrompt,
      input: 'x',
      schema,
    });
    await expect(p).rejects.toBeInstanceOf(ClaudeUsageLimitError);
    await expect(p).rejects.toThrow(
      /Claude usage limit reached until 2027-01-01 12:00 UTC/,
    );
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('maps a signed-out host to a typed error, and other failures to the kind', async () => {
    const out = (kind: 'not_subscription' | 'timeout') =>
      new ClaudeCliCompletionClient(config, async () => ({
        ok: false,
        kind,
        message: 'm',
      })).complete({ prompt: parseBodyPrompt, input: 'x', schema });
    await expect(out('not_subscription')).rejects.toMatchObject({
      kind: 'not_subscription',
    });
    await expect(out('timeout')).rejects.toBeInstanceOf(ClaudeHostError);
  });

  it('refuses to build without a host URL and secret: it never spawns claude itself', () => {
    expect(() => new ClaudeCliCompletionClient(config)).toThrow(
      /AGON_CLAUDE_HOST_URL/,
    );
  });
});
