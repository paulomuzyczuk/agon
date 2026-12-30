import { NextResponse } from 'next/server';
import { z } from 'zod';
import { proposalDecisionSchema } from '@/lib/coachProposal';
import { decideProposal, ProposalError } from '@/services/coachProposals';
import { logger } from '@/services/logger';

// POST /api/coach/proposals/:id {action: 'apply' | 'dismiss'} — the athlete's decision on
// a change Leonidas proposed (MZY-663). This is the ONLY route that can write the plan
// on the coach's behalf, and only because the athlete tapped Apply. Behind the session
// gate in middleware.ts. Replay-safe: the same decision twice writes once.
export const dynamic = 'force-dynamic';

const idSchema = z.string().uuid('proposal id must be a UUID');

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success)
    return NextResponse.json(
      { error: id.error.issues[0]!.message },
      { status: 400 },
    );
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'body must be JSON' }, { status: 400 });
  }
  const parsed = proposalDecisionSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json(
      { error: "action must be 'apply' or 'dismiss'" },
      { status: 400 },
    );
  try {
    return NextResponse.json({
      proposal: await decideProposal(id.data, parsed.data.action),
    });
  } catch (err) {
    if (err instanceof ProposalError)
      return NextResponse.json({ error: err.message }, { status: err.status });
    logger.error(
      'coach proposal failed',
      { route: '/api/coach/proposals/[id]' },
      err,
    );
    return NextResponse.json(
      { error: 'proposal unavailable' },
      { status: 503 },
    );
  }
}
