import { NextResponse } from 'next/server';
import { askRequestSchema } from '@/lib/ask';
import { answerQuestion, askClientFromEnv } from '@/services/ask';
import { logger } from '@/services/logger';

// POST /api/ask {question, date?} — "Ask Agon" (MZY-635). Behind the session
// gate in middleware.ts like every route. Read-only: the model cannot change
// anything. The question and the answer are NOT logged (health data); only
// sizes and timing are.
export const dynamic = 'force-dynamic';
export const maxDuration = 130;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'body must be JSON' }, { status: 400 });
  }
  const parsed = askRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid request', detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const { client, model } = askClientFromEnv();
    const result = await answerQuestion(parsed.data, { client, model });
    logger.info('ask answered', {
      route: '/api/ask',
      model: result.model,
      questionChars: parsed.data.question.length,
      contextChars: result.contextChars,
      answerChars: result.answer.length,
      durationMs: result.durationMs,
    });
    return NextResponse.json({
      answer: result.answer,
      sources: result.sources,
      model: result.model,
    });
  } catch (err) {
    logger.error('ask failed', { route: '/api/ask' }, err);
    const unreachable =
      err instanceof Error &&
      /fetch failed|ECONNREFUSED|ollama completion|did not answer/i.test(
        err.message,
      );
    return NextResponse.json(
      {
        error: unreachable
          ? 'the local model is not reachable right now'
          : 'the model returned an answer that could not be used',
      },
      { status: unreachable ? 503 : 502 },
    );
  }
}
