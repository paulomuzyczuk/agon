import { query } from './db';
import type { ModelUsageTotal, MonthlyUsage } from '../lib/coachUsage';
import type { TokenUsage } from './claudeHost/protocol';

// The token log of the Coach (MZY-764): one numbers-only row per model call in coach_usage.
// Nothing here takes or returns a question, an excerpt or an answer, and no money figure exists.

export interface UsageRecord {
  messageId: string;
  provider: string;
  model: string;
  remote: boolean;
  outcome: 'answered' | 'withheld' | 'failed';
  /** Undefined when the provider reported nothing: the counts are stored as NULL (unknown), never as 0. */
  usage?: TokenUsage;
  durationMs?: number;
}

/** Records the call once per reply (a second record for the same message is ignored). */
export async function recordUsage(r: UsageRecord): Promise<void> {
  const u = r.usage;
  await query(
    `INSERT INTO public.coach_usage
       (message_id, model_provider, model_id, remote, outcome,
        input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, duration_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (message_id) DO NOTHING`,
    [
      r.messageId,
      r.provider,
      r.model,
      r.remote,
      r.outcome,
      u?.inputTokens ?? null,
      u?.outputTokens ?? null,
      u?.cacheReadTokens ?? null,
      u?.cacheCreationTokens ?? null,
      r.durationMs ?? null,
    ],
  );
}

type TotalRow = {
  model_provider: string;
  model_id: string;
  remote: boolean;
  answers: string;
  counted: string;
  input: string | null;
  output: string | null;
  cache_read: string | null;
  cache_creation: string | null;
};

/** Tokens by model since the first of the month (UTC), remote models first, then by most input. */
export async function usageThisMonth(
  now: Date = new Date(),
): Promise<MonthlyUsage> {
  const { rows } = await query<TotalRow>(
    `SELECT model_provider, model_id, remote,
            count(*) AS answers,
            count(input_tokens) AS counted,
            sum(input_tokens) AS input,
            sum(output_tokens) AS output,
            sum(cache_read_tokens) AS cache_read,
            sum(cache_creation_tokens) AS cache_creation
       FROM public.coach_usage
      WHERE created_at >= date_trunc('month', $1::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
      GROUP BY model_provider, model_id, remote
      ORDER BY remote DESC, sum(coalesce(input_tokens, 0) + coalesce(cache_read_tokens, 0)
                              + coalesce(cache_creation_tokens, 0)) DESC, model_id`,
    [now.toISOString()],
  );
  const models: ModelUsageTotal[] = rows.map((r) => ({
    provider: r.model_provider,
    model: r.model_id,
    remote: r.remote,
    answers: Number(r.answers),
    counted: Number(r.counted),
    inputTokens: Number(r.input ?? 0),
    outputTokens: Number(r.output ?? 0),
    cacheReadTokens: Number(r.cache_read ?? 0),
    cacheCreationTokens: Number(r.cache_creation ?? 0),
  }));
  return { month: `${now.toISOString().slice(0, 7)}-01`, models };
}
