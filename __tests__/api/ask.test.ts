import { POST } from '@/app/api/ask/route';

jest.mock('@/services/ask', () => ({
  askClientFromEnv: jest.fn(() => ({ client: {}, model: 'test-model' })),
  answerQuestion: jest.fn(),
}));
jest.mock('@/services/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
import { answerQuestion } from '@/services/ask';
import { logger } from '@/services/logger';

const answer = answerQuestion as jest.Mock;
const post = (body: unknown, raw = false) =>
  POST(
    new Request('http://x/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw ? (body as string) : JSON.stringify(body),
    }),
  );

beforeEach(() => jest.clearAllMocks());

describe('POST /api/ask', () => {
  it('answers with the text, sources and model only', async () => {
    answer.mockResolvedValue({
      answer: 'Slept 7 h.',
      sources: ['wellness'],
      model: 'm',
      durationMs: 5,
      contextChars: 10,
    });
    const res = await post({
      question: 'How was my sleep?',
      date: '2026-12-27',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      answer: 'Slept 7 h.',
      sources: ['wellness'],
      model: 'm',
    });
    expect(answer).toHaveBeenCalledWith(
      { question: 'How was my sleep?', date: '2026-12-27' },
      expect.anything(),
    );
  });

  it('never logs the question or the answer (health data)', async () => {
    answer.mockResolvedValue({
      answer: 'SECRET-ANSWER',
      sources: [],
      model: 'm',
      durationMs: 5,
      contextChars: 10,
    });
    await post({ question: 'SECRET-QUESTION about my knee' });
    expect(JSON.stringify((logger.info as jest.Mock).mock.calls)).not.toMatch(
      /SECRET/,
    );
  });

  it.each([
    ['not json', true],
    [{ question: 'hi' }, false],
    [{ question: 'x'.repeat(501) }, false],
    [{ question: 'fine question', date: 'tomorrow' }, false],
    [{}, false],
  ])('rejects %j with 400 and never calls the model', async (body, raw) => {
    const res = await post(body, raw);
    expect(res.status).toBe(400);
    expect(answer).not.toHaveBeenCalled();
  });

  it('maps an unreachable model to 503 without leaking the error text', async () => {
    answer.mockRejectedValue(
      new Error('ollama completion: request failed (500) /internal/path'),
    );
    const res = await post({ question: 'How was my sleep?' });
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(
      /internal|path|ollama/i,
    );
  });

  it('maps an unusable model reply to 502', async () => {
    answer.mockRejectedValue(
      new Error('Invalid input: expected string, received undefined'),
    );
    expect((await post({ question: 'How was my sleep?' })).status).toBe(502);
  });
});
