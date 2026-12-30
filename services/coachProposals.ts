import { query } from './db';
import {
  RESOLVED_DATE,
  SESSION_FROM,
  SESSION_SELECT,
  resolveSessionRow,
  type SessionRow,
} from './plannedSessionView';
import { upsertAdjustment } from './sessionAdjustments';
import { logger } from './logger';
import type {
  CoachProposalView,
  ProposalDecision,
  ProposalStatus,
  StoredPlanProposal,
  StoredProposal,
} from '../lib/coachProposal';
import { applyGoalChange, applyMealChange, StaleProposal } from './coachDiet';

// Proposals Leonidas makes (MZY-663) and what the athlete does with them.
//
// The rules, each with a test in __tests__/integration/coachProposals.test.ts:
//  - storing a proposal writes nothing to the plan;
//  - Apply is the only path to a write, and it goes through upsertAdjustment (the
//    same session_adjustments path as `pnpm session:adjust` and Calendar edits);
//  - Apply is replay-safe: a second tap, a retry or two racing taps write once;
//  - a session that changed since the card was made is not overwritten: the card
//    goes stale and nothing is written;
//  - Not now discards the proposal and writes nothing.

export class ProposalError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type ProposalRow = {
  id: string;
  status: ProposalStatus;
  payload: StoredProposal;
  decided_at: string | null;
  message_id: string;
};

const toView = (r: ProposalRow): CoachProposalView => ({
  id: r.id,
  status: r.status,
  // Before MZY-667 a source was a wiki page name; those are not works, so they are not shown.
  proposal: {
    ...r.payload,
    sources: (r.payload.sources ?? []).filter((s) => !s.startsWith('wiki/')),
  },
  decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
});

const COLUMNS = 'id, status, payload, decided_at, message_id';

export async function storeProposal(
  messageId: string,
  proposal: StoredProposal,
): Promise<string> {
  const sessionId =
    proposal.kind === 'plan_adjustment'
      ? proposal.session.plannedSessionId
      : null;
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.coach_proposals (message_id, kind, payload, planned_session_id)
     VALUES ($1, $2, $3::jsonb, $4) RETURNING id`,
    [messageId, proposal.kind, JSON.stringify(proposal), sessionId],
  );
  return rows[0]!.id;
}

/** The proposals of a set of replies, by message id. */
export async function proposalsByMessage(
  messageIds: string[],
): Promise<Map<string, CoachProposalView>> {
  if (messageIds.length === 0) return new Map();
  const { rows } = await query<ProposalRow>(
    `SELECT ${COLUMNS} FROM public.coach_proposals WHERE message_id = ANY($1::uuid[])`,
    [messageIds],
  );
  return new Map(rows.map((r) => [r.message_id, toView(r)]));
}

async function getRow(id: string): Promise<ProposalRow> {
  const { rows } = await query<ProposalRow>(
    `SELECT ${COLUMNS} FROM public.coach_proposals WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw new ProposalError(404, 'coach: proposal not found');
  return rows[0];
}

/** Move a pending proposal to a decided status; null when it was not pending any more. */
async function claim(
  id: string,
  status: Exclude<ProposalStatus, 'pending'>,
): Promise<ProposalRow | null> {
  const { rows } = await query<ProposalRow>(
    `UPDATE public.coach_proposals SET status = $2, decided_at = now()
      WHERE id = $1 AND status = 'pending' RETURNING ${COLUMNS}`,
    [id, status],
  );
  return rows[0] ?? null;
}

async function currentSession(
  plannedSessionId: string,
): Promise<SessionRow | null> {
  const { rows } = await query<SessionRow>(
    `SELECT ${SESSION_SELECT} ${SESSION_FROM} WHERE p.id = $1`,
    [plannedSessionId],
  );
  return rows[0] ?? null;
}

/** Does the session still look the way it did when the card was made? */
function unchanged(
  session: SessionRow | null,
  p: StoredPlanProposal,
): session is SessionRow {
  if (!session || !['planned', 'synced'].includes(session.status)) return false;
  const now = resolveSessionRow(session).resolved;
  return (
    now.date === p.from.date && now.targetDistanceKm === p.from.targetDistanceKm
  );
}

/** An existing note is the athlete's: the proposal's note is added after it, once. */
function joinNote(existing: string | null, added: string): string {
  if (!existing) return added;
  return existing.includes(added) ? existing : `${existing} · ${added}`;
}

/** The card no longer matches the stored data: mark it stale and refuse, writing nothing. */
async function goStale(id: string): Promise<never> {
  await query(
    `UPDATE public.coach_proposals SET status = 'stale' WHERE id = $1`,
    [id],
  );
  throw new ProposalError(
    409,
    'coach: this changed since it was proposed; nothing was written',
  );
}

async function applyPlan(id: string, p: StoredPlanProposal): Promise<void> {
  const session = await currentSession(p.session.plannedSessionId);
  if (!unchanged(session, p)) return goStale(id);
  await upsertAdjustment(
    p.session.plannedSessionId,
    {
      ...(p.patch.date ? { date: p.patch.date } : {}),
      ...(p.patch.targetDistanceKm !== undefined
        ? { targetDistanceKm: p.patch.targetDistanceKm }
        : {}),
      ...(p.patch.note
        ? { note: joinNote(session.adj_note, p.patch.note) }
        : {}),
    },
    'manual',
  );
}

/** The write for each kind of proposal; every one is a stale-checked, once-only change. */
async function applyProposal(row: ProposalRow): Promise<void> {
  const p = row.payload;
  try {
    if (p.kind === 'plan_adjustment') await applyPlan(row.id, p);
    else if (p.kind === 'nutrition_goal') await applyGoalChange(p);
    else await applyMealChange(p);
  } catch (err) {
    if (err instanceof StaleProposal) return goStale(row.id);
    throw err;
  }
}

/**
 * Apply or dismiss a proposal. Deciding twice the same way returns the stored result
 * without writing again; deciding the other way is a 409.
 */
export async function decideProposal(
  id: string,
  action: ProposalDecision,
): Promise<CoachProposalView> {
  const wanted = action === 'apply' ? 'applied' : 'dismissed';
  const claimed = await claim(id, wanted);
  if (!claimed) {
    const row = await getRow(id);
    if (row.status === wanted) return toView(row); // replay: already done, nothing written
    throw new ProposalError(
      409,
      `coach: this proposal is already ${row.status}`,
    );
  }
  if (action === 'dismiss') return toView(claimed);
  try {
    await applyProposal(claimed);
  } catch (err) {
    if (!(err instanceof ProposalError)) {
      // The write failed, so the athlete can tap again: put the card back to pending.
      await query(
        `UPDATE public.coach_proposals SET status = 'pending', decided_at = NULL WHERE id = $1 AND status = 'applied'`,
        [id],
      );
      logger.error('coach proposal apply failed', { proposalId: id }, err);
    }
    throw err;
  }
  logger.info('coach proposal applied', {
    proposalId: id,
    kind: claimed.payload.kind,
  });
  return toView(await getRow(id));
}

/** Sessions that sit in the proposal window and can be proposed against, for the context loader. */
export async function listProposableSessions(
  from: string,
  to: string,
): Promise<SessionRow[]> {
  const { rows } = await query<SessionRow>(
    `SELECT ${SESSION_SELECT} ${SESSION_FROM}
      WHERE ${RESOLVED_DATE} BETWEEN $1 AND $2
        AND p.session_kind <> 'rest' AND p.status IN ('planned', 'synced')
      ORDER BY ${RESOLVED_DATE}, p.start_time NULLS LAST, p.session_kind
      LIMIT 14`,
    [from, to],
  );
  return rows;
}
