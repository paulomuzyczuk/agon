import { answerQuestion, type AskLoaders } from '@/services/ask';
import { FakeCompletionClient, fakeCompletionReturning } from '@/services/llm';

const loaders: AskLoaders = {
  blocks: async () => [{ title: 'wellness', text: 'Sleep 7 h 32, HRV 64 ms' }],
  vault: async (terms) =>
    terms.includes('sleep')
      ? [
          {
            page: 'sleep-recovery.md',
            text: 'Sleep need rises with training load.',
          },
        ]
      : [],
};

describe('answerQuestion', () => {
  it('sends the data and the vault excerpt to the model and returns the validated answer', async () => {
    const client = fakeCompletionReturning({
      answer: 'You slept 7 h 32.',
      sources: ['wellness'],
    });
    const r = await answerQuestion(
      { question: 'How was my sleep?', date: '2026-12-27' },
      { client, model: 'qwen2.5:7b', loaders },
    );
    expect(r).toMatchObject({
      answer: 'You slept 7 h 32.',
      sources: ['wellness'],
      model: 'qwen2.5:7b',
    });
    const sent = client.calls[0]!;
    expect(sent.prompt.id).toBe('ask');
    expect(sent.input).toContain('Sleep 7 h 32, HRV 64 ms');
    expect(sent.input).toContain('[sleep-recovery.md]');
    expect(sent.input).toContain('Today is 2026-12-27');
  });

  it('rejects a model reply that does not match the schema', async () => {
    const client = fakeCompletionReturning({ text: 'not the shape' });
    await expect(
      answerQuestion(
        { question: 'How was my sleep?' },
        { client, model: 'm', loaders },
      ),
    ).rejects.toThrow();
  });

  it('works with no vault excerpts and no data blocks', async () => {
    const client = fakeCompletionReturning({
      answer: 'I do not have data for that.',
    });
    const r = await answerQuestion(
      { question: 'What is my weekly volume?' },
      {
        client,
        model: 'm',
        loaders: { blocks: async () => [], vault: async () => [] },
      },
    );
    expect(r.sources).toEqual([]);
    expect(client.calls[0]!.input).toContain('(no data available)');
  });

  it('gives up with a clear error when the model is too slow', async () => {
    const slow = new FakeCompletionClient(
      () => new Promise(() => undefined) as unknown,
    );
    // the fake validates synchronously, so wrap a client that never resolves
    const client = { complete: () => new Promise<never>(() => undefined) };
    await expect(
      answerQuestion(
        { question: 'How was my sleep?' },
        { client, model: 'm', loaders, timeoutMs: 20 },
      ),
    ).rejects.toThrow(/did not answer within/);
    expect(slow.calls).toHaveLength(0);
  });
});
