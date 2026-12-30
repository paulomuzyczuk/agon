import { NextResponse } from 'next/server';
import { z } from 'zod';
import { listReminderHistory } from '@/services/reminders';
import { logger } from '@/services/logger';

// GET /api/reminders/history?limit=30 — what the reminder loop handled: sent,
// skipped (and why) or failed. Read-only. The rules themselves are synced rows.
export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(30),
});

export async function GET(request: Request) {
  const parsed = QuerySchema.safeParse({
    limit: new URL(request.url).searchParams.get('limit') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    return NextResponse.json({
      history: await listReminderHistory(parsed.data.limit),
    });
  } catch (err) {
    logger.error(
      'reminder history failed',
      { route: '/api/reminders/history' },
      err,
    );
    return NextResponse.json(
      { error: 'reminder history unavailable' },
      { status: 503 },
    );
  }
}
