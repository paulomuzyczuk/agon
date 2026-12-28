import { NextResponse } from 'next/server';
import { listThreads } from '@/services/coachStore';
import { logger } from '@/services/logger';

// GET /api/coach/threads — past conversations, newest first.
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json({ threads: await listThreads() });
  } catch (err) {
    logger.error('coach threads failed', { route: '/api/coach/threads' }, err);
    return NextResponse.json({ error: 'threads unavailable' }, { status: 503 });
  }
}
