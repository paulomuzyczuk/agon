import { NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteThread, getMessages, threadExists } from '@/services/coachStore';
import { logger } from '@/services/logger';

// GET /api/coach/threads/:id — the messages of one thread, oldest first.
// DELETE /api/coach/threads/:id — delete the thread and its messages for good.
export const dynamic = 'force-dynamic';

const idSchema = z.string().uuid('thread id must be a UUID');

type Ctx = { params: Promise<{ id: string }> };

async function parseId(ctx: Ctx) {
  return idSchema.safeParse((await ctx.params).id);
}

export async function GET(_request: Request, ctx: Ctx) {
  const id = await parseId(ctx);
  if (!id.success)
    return NextResponse.json(
      { error: id.error.issues[0]!.message },
      { status: 400 },
    );
  try {
    if (!(await threadExists(id.data)))
      return NextResponse.json({ error: 'thread not found' }, { status: 404 });
    return NextResponse.json({
      threadId: id.data,
      messages: await getMessages(id.data),
    });
  } catch (err) {
    logger.error(
      'coach thread failed',
      { route: '/api/coach/threads/[id]' },
      err,
    );
    return NextResponse.json({ error: 'thread unavailable' }, { status: 503 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const id = await parseId(ctx);
  if (!id.success)
    return NextResponse.json(
      { error: id.error.issues[0]!.message },
      { status: 400 },
    );
  try {
    const gone = await deleteThread(id.data);
    return gone
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: 'thread not found' }, { status: 404 });
  } catch (err) {
    logger.error(
      'coach thread delete failed',
      { route: '/api/coach/threads/[id]' },
      err,
    );
    return NextResponse.json({ error: 'thread unavailable' }, { status: 503 });
  }
}
