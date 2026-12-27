import { NextResponse } from 'next/server';
import { z } from 'zod';
import { plannedLiftsOn } from '@/services/liftingToday';
import { logger } from '@/services/logger';

// GET /api/lifting/today?date=YYYY-MM-DD — the planned lift(s) of the athlete's
// local day (the device sends its own date, so the answer never depends on the
// server's timezone). Cached by the service worker like every GET /api/*.
export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
});

export async function GET(request: Request) {
  const parsed = QuerySchema.safeParse({
    date: new URL(request.url).searchParams.get('date') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    return NextResponse.json({
      date: parsed.data.date,
      planned: await plannedLiftsOn(parsed.data.date),
    });
  } catch (err) {
    logger.error('lifting today failed', { route: '/api/lifting/today' }, err);
    return NextResponse.json(
      { error: 'lifting plan unavailable' },
      { status: 503 },
    );
  }
}
