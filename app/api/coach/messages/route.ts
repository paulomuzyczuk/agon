import { NextResponse } from 'next/server';
import { coachMessageRequestSchema } from '@/lib/coach';
import { parseRemoteCap } from '@/lib/coachModels';
import { askLeonidas, CoachError } from '@/services/coach';
import { logger } from '@/services/logger';

// POST /api/coach/messages {threadId?, question, modelId} — ask Leonidas one question.
// Behind the session gate in middleware.ts. modelId is required: the athlete picks
// the model for every answer and the server never chooses one (a remote model is
// only ever reached because it was named here). Read-only for the athlete's data;
// it writes only the conversation. Question and answer are not logged.
export const dynamic = 'force-dynamic';
export const maxDuration = 130;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'body must be JSON' }, { status: 400 });
  }
  const parsed = coachMessageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid request', detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const reply = await askLeonidas(parsed.data, {
      remoteCap: parseRemoteCap(process.env.AGON_COACH_REMOTE_MAX_PER_MONTH),
    });
    return NextResponse.json(reply);
  } catch (err) {
    if (err instanceof CoachError)
      return NextResponse.json(
        { error: err.message, threadId: err.threadId ?? null },
        { status: err.status },
      );
    logger.error('coach failed', { route: '/api/coach/messages' }, err);
    return NextResponse.json({ error: 'coach unavailable' }, { status: 500 });
  }
}
