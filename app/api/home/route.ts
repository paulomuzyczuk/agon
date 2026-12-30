import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getHomeBrief } from '@/services/homeBrief';
import { logger } from '@/services/logger';

// GET /api/home?date=YYYY-MM-DD — what the home page needs for the athlete's
// local day: the plan, whether last night's sleep arrived, the last weight
// entry. The device sends its own date. Read-only.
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
    return NextResponse.json(await getHomeBrief(parsed.data.date));
  } catch (err) {
    logger.error('home brief failed', { route: '/api/home' }, err);
    return NextResponse.json(
      { error: 'home brief unavailable' },
      { status: 503 },
    );
  }
}
