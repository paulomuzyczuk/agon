import { query } from './db';
import type { CoachMessage, CoachOutcome, CoachThread } from '../lib/coach';
import type { CoachProposalView } from '../lib/coachProposal';
import { proposalsByMessage } from './coachProposals';

// Persistence of the coach chat (MZY-661): plain SQL over coach_threads and
// coach_messages. Server-only tables; nothing here is synced.

/** A reply still pending this long after it started was lost (restart, crash): it is shown as failed. */
export const PENDING_EXPIRES_S = 180;

type MessageRow = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  outcome: CoachOutcome | null;
  model_provider: string | null;
  model_id: string | null;
  remote: boolean | null;
  sources: string[];
  error: string | null;
  created_at: string;
};

const toMessage = (
  r: MessageRow,
  proposal: CoachProposalView | null,
): CoachMessage => ({
  id: r.id,
  role: r.role,
  content: r.content,
  outcome: r.outcome,
  modelProvider: r.model_provider,
  modelId: r.model_id,
  remote: r.remote,
  // Before MZY-667 a source was a wiki page name; those are not works, so they are not shown.
  sources: Array.isArray(r.sources)
    ? r.sources.filter((s) => typeof s === 'string' && !s.startsWith('wiki/'))
    : [],
  error: r.error,
  createdAt: new Date(r.created_at).toISOString(),
  proposal,
});

export async function listThreads(limit = 50): Promise<CoachThread[]> {
  const { rows } = await query<{
    id: string;
    title: string;
    updated_at: string;
  }>(
    `SELECT id, title, updated_at FROM public.coach_threads ORDER BY updated_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

export async function threadExists(id: string): Promise<boolean> {
  const { rowCount } = await query(
    `SELECT 1 FROM public.coach_threads WHERE id = $1`,
    [id],
  );
  return (rowCount ?? 0) > 0;
}

export async function createThread(title: string): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.coach_threads (title) VALUES ($1) RETURNING id`,
    [title],
  );
  return rows[0]!.id;
}

export async function deleteThread(id: string): Promise<boolean> {
  const { rowCount } = await query(
    `DELETE FROM public.coach_threads WHERE id = $1`,
    [id],
  );
  return (rowCount ?? 0) > 0;
}

/** Messages oldest first. A pending reply older than PENDING_EXPIRES_S is closed as failed first. */
export async function getMessages(threadId: string): Promise<CoachMessage[]> {
  await query(
    `UPDATE public.coach_messages
        SET outcome = 'failed', error = 'no reply was recorded (the server may have restarted)'
      WHERE thread_id = $1 AND outcome = 'pending'
        AND created_at < now() - make_interval(secs => $2)`,
    [threadId, PENDING_EXPIRES_S],
  );
  const { rows } = await query<MessageRow>(
    `SELECT id, role, content, outcome, model_provider, model_id, remote, sources, error, created_at
       FROM public.coach_messages WHERE thread_id = $1 ORDER BY created_at, role DESC, id`,
    [threadId],
  );
  const proposals = await proposalsByMessage(
    rows.filter((r) => r.role === 'assistant').map((r) => r.id),
  );
  return rows.map((r) => toMessage(r, proposals.get(r.id) ?? null));
}

export async function addUserMessage(
  threadId: string,
  content: string,
): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.coach_messages (thread_id, role, content) VALUES ($1, 'user', $2) RETURNING id`,
    [threadId, content],
  );
  await query(
    `UPDATE public.coach_threads SET updated_at = now() WHERE id = $1`,
    [threadId],
  );
  return rows[0]!.id;
}

export interface AssistantStart {
  threadId: string;
  provider: string | null;
  model: string | null;
  remote: boolean | null;
  promptId: string;
  promptVersion: string;
}

/** The reply row exists BEFORE the model is called: a remote attempt is counted even if it never returns. */
export async function startAssistantMessage(
  a: AssistantStart,
): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.coach_messages
       (thread_id, role, outcome, model_provider, model_id, remote, prompt_id, prompt_version)
     VALUES ($1, 'assistant', 'pending', $2, $3, $4, $5, $6) RETURNING id`,
    [a.threadId, a.provider, a.model, a.remote, a.promptId, a.promptVersion],
  );
  return rows[0]!.id;
}

export async function finishAssistantMessage(
  id: string,
  r: {
    outcome: 'answered' | 'vault_empty' | 'withheld' | 'failed';
    content?: string;
    sources?: string[];
    durationMs?: number;
    error?: string;
  },
): Promise<void> {
  await query(
    `UPDATE public.coach_messages
        SET outcome = $2, content = $3, sources = $4::jsonb, duration_ms = $5, error = $6
      WHERE id = $1`,
    [
      id,
      r.outcome,
      r.content ?? '',
      JSON.stringify(r.sources ?? []),
      r.durationMs ?? null,
      r.error ?? null,
    ],
  );
}

/** Remote replies started since the first of the month (UTC), pending and failed ones included. */
export async function remoteAnswersThisMonth(
  now: Date = new Date(),
): Promise<number> {
  const { rows } = await query<{ n: string }>(
    `SELECT count(*) AS n FROM public.coach_messages
      WHERE remote AND created_at >= date_trunc('month', $1::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [now.toISOString()],
  );
  return Number(rows[0]?.n ?? 0);
}
