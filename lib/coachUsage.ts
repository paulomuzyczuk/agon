// Token usage of Coach answers (MZY-764): the shapes and wording shared by the server and the
// picker. Numbers only. The tokens are counted by Agon from what the provider reported; they are
// not the Claude plan's own meter (it cannot be read from the CLI), and no money figure exists
// anywhere in this feature: the CLI's cost field is an estimate and is dropped at the host service.

export interface UsageCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

/** One model's total for the month. */
export interface ModelUsageTotal extends UsageCounts {
  provider: string;
  model: string;
  remote: boolean;
  /** Answers that called this model this month, failed ones included. */
  answers: number;
  /** How many of them reported token counts; the sums cover only these. */
  counted: number;
}

export interface MonthlyUsage {
  /** First day of the month, UTC, as YYYY-MM-01. */
  month: string;
  models: ModelUsageTotal[];
}

/** "812", "12.3k", "1.2M": short, one decimal at most. */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${trim(n / 1000)}k`;
  return `${trim(n / 1_000_000)}M`;
}

const trim = (x: number): string =>
  (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10).toString();

/** Input counted the way the CLI reports it: fresh input plus what was read from or written to the cache. */
export const totalInput = (u: UsageCounts): number =>
  u.inputTokens + u.cacheReadTokens + u.cacheCreationTokens;
