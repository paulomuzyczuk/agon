import { z } from 'zod';
import { OllamaCompletionClient } from '@/services/llm/adapters/ollamaCompletion';
import type { PromptTemplate } from '@/services/llm/prompts/types';

// Ollama adapter with `fetch` stubbed — asserts request shaping (native /api/chat,
// format:json, temperature 0), and that the reply is validated against the
// CALLER's schema (not any provider structured-output feature). No network.

const prompt: PromptTemplate = {
  id: 'test',
  version: 'v1',
  system: 'You extract JSON.',
  buildUser: (input: string) => `Parse: ${input}`,
};

const schema = z.object({ distanceKm: z.number(), effort: z.string() });

function mockFetch(status: number, body: unknown) {
  return jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: `HTTP ${status}`,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response);
}

afterEach(() => jest.restoreAllMocks());

describe('OllamaCompletionClient', () => {
  it('POSTs /api/chat with json format + temperature 0 and validates the reply', async () => {
    const fetchMock = mockFetch(200, {
      message: {
        role: 'assistant',
        content: '{"distanceKm": 10, "effort": "easy"}',
      },
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const client = new OllamaCompletionClient({
      provider: 'ollama',
      model: 'qwen2.5:7b',
      baseUrl: 'http://localhost:11434',
    });
    const out = await client.complete({
      prompt,
      input: 'ran 10k easy',
      schema,
    });

    expect(out).toEqual({ distanceKm: 10, effort: 'easy' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://localhost:11434/api/chat');
    const sent = JSON.parse((init as RequestInit).body as string);
    expect(sent.model).toBe('qwen2.5:7b');
    expect(sent.stream).toBe(false);
    expect(sent.format).toBe('json');
    expect(sent.options.temperature).toBe(0);
    expect(sent.messages[0]).toEqual({
      role: 'system',
      content: 'You extract JSON.',
    });
    expect(sent.messages[1].content).toContain('ran 10k easy');
  });

  it('handles a fenced JSON reply (extractJson tolerates it)', async () => {
    global.fetch = mockFetch(200, {
      message: { content: '```json\n{"distanceKm": 5, "effort": "hard"}\n```' },
    }) as unknown as typeof fetch;
    const client = new OllamaCompletionClient({
      provider: 'ollama',
      model: 'm',
    });
    expect(await client.complete({ prompt, input: 'x', schema })).toEqual({
      distanceKm: 5,
      effort: 'hard',
    });
  });

  it('defaults the base URL to localhost:11434', async () => {
    const fetchMock = mockFetch(200, {
      message: { content: '{"distanceKm":1,"effort":"e"}' },
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    await new OllamaCompletionClient({
      provider: 'ollama',
      model: 'm',
    }).complete({
      prompt,
      input: 'x',
      schema,
    });
    expect(fetchMock.mock.calls[0]![0]).toBe('http://localhost:11434/api/chat');
  });

  it('throws a helpful error on a non-2xx response', async () => {
    global.fetch = mockFetch(404, {
      error: 'model not found',
    }) as unknown as typeof fetch;
    const client = new OllamaCompletionClient({
      provider: 'ollama',
      model: 'missing',
    });
    await expect(
      client.complete({ prompt, input: 'x', schema }),
    ).rejects.toThrow(/is Ollama running/);
  });

  it('passes a 300 s abort signal by default and a clear error when it fires', async () => {
    const fetchMock = jest.fn().mockRejectedValue(
      Object.assign(new Error('The operation timed out.'), {
        name: 'TimeoutError',
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const client = new OllamaCompletionClient({
      provider: 'ollama',
      model: 'qwen2.5:7b',
      baseUrl: 'http://localhost:11434',
    });
    await expect(
      client.complete({ prompt, input: 'x', schema }),
    ).rejects.toThrow(/timed out after 300s/);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).signal).toBeInstanceOf(
      AbortSignal,
    );
  });

  it('honours a configured timeoutMs', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('t'), { name: 'TimeoutError' }),
      ) as unknown as typeof fetch;
    const client = new OllamaCompletionClient({
      provider: 'ollama',
      model: 'm',
      timeoutMs: 5000,
    });
    await expect(
      client.complete({ prompt, input: 'x', schema }),
    ).rejects.toThrow(/after 5s/);
  });
});

describe('OllamaCompletionClient usage (MZY-764)', () => {
  const run = async (body: Record<string, unknown>) => {
    global.fetch = mockFetch(200, {
      message: {
        role: 'assistant',
        content: '{"distanceKm": 1, "effort": "e"}',
      },
      ...body,
    }) as unknown as typeof fetch;
    const seen: unknown[] = [];
    await new OllamaCompletionClient({
      provider: 'ollama',
      model: 'zz-local',
    }).complete({ prompt, input: 'x', schema, onUsage: (u) => seen.push(u) });
    return seen;
  };
  it('reports prompt and generated token counts when Ollama gives them', async () => {
    expect(await run({ prompt_eval_count: 321, eval_count: 45 })).toEqual([
      {
        inputTokens: 321,
        outputTokens: 45,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
      },
    ]);
  });
  it('reports nothing when it does not', async () => {
    expect(await run({})).toEqual([]);
  });
});
