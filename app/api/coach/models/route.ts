import { NextResponse } from 'next/server';
import { parseRemoteCap } from '@/lib/coachModels';
import { listModels } from '@/services/coachModels';
import { remoteAnswersThisMonth } from '@/services/coachStore';
import { usageThisMonth } from '@/services/coachUsage';
import { logger } from '@/services/logger';

// GET /api/coach/models — the models Leonidas can answer with, each marked local or
// remote, available or disabled with the reason, plus this month's remote count and
// the optional cap. Calls no model: nothing is spent or sent anywhere by listing.
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [{ models, invalid }, used, usage] = await Promise.all([
      listModels(),
      remoteAnswersThisMonth(),
      usageThisMonth(),
    ]);
    return NextResponse.json({
      models,
      invalid,
      remoteUsage: {
        month: used,
        cap: parseRemoteCap(process.env.AGON_COACH_REMOTE_MAX_PER_MONTH),
      },
      // Tokens counted by Agon this month, by model (MZY-764). Numbers only.
      tokenUsage: usage,
    });
  } catch (err) {
    logger.error('coach models failed', { route: '/api/coach/models' }, err);
    return NextResponse.json(
      { error: 'model list unavailable' },
      { status: 503 },
    );
  }
}
