import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  buildHistory,
  type RacePredictionHistoryResponse,
} from '@/lib/racePredictionHistory';
import { loadSnapshotRows } from '@/services/racePredictionSnapshots';
import { logger } from '@/services/logger';

// GET /api/race-predictions/history?weeks=26 — the weekly snapshots (MZY-645) as one
// series per distance with the change since last week and four weeks ago. Read-only
// and never cached (the sync job writes a new snapshot on the first run of each week).
export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  weeks: z.coerce.number().int().min(1).max(104).default(26),
});

export async function GET(request: Request) {
  const raw = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = QuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const rows = await loadSnapshotRows(parsed.data.weeks);
    const body: RacePredictionHistoryResponse = { series: buildHistory(rows) };
    return NextResponse.json(body);
  } catch (err) {
    logger.error(
      'race-prediction history failed',
      { route: '/api/race-predictions/history' },
      err,
    );
    return NextResponse.json({ error: 'history unavailable' }, { status: 503 });
  }
}
