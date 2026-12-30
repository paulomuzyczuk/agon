import { catalogLines, freshnessNotes, tablesToLines } from '@/lib/askContext';
import {
  askAnswerSchema,
  buildAskInput,
  questionTerms,
  type AskAnswer,
  type ContextBlock,
  type VaultExcerpt,
} from '@/lib/ask';
import {
  completionConfigFromEnv,
  getCompletionClient,
  type LlmCompletionClient,
} from '@/services/llm';
import { askPrompt } from '@/services/llm/prompts';
import { logger } from '@/services/logger';
import {
  dataFreshness,
  recentRuns,
  trainingSummary,
  weeklyPlan,
} from '@/services/mcp/curated';
import { illnessContext } from '@/services/mcp/curatedIllness';
import { racePredictionChanges } from '@/services/mcp/curatedPredictions';
import { wellnessRows } from '@/services/mcp/curatedWellness';
import type { CoachSource } from '@/lib/coachSources';
import { searchVault, type VaultMatch } from '@/services/mcp/vault';
import {
  loadBookIndex,
  pageSources,
  sourcesFor,
  type BookIndex,
} from '@/services/coachSources';

// "Ask Agon" (MZY-635). One question in, one grounded answer out, from a LOCAL
// model (Ollama on the tower by default): no health data leaves the machine.
//
// Read-only by construction: the context comes from the MCP layer's curated
// queries (READ ONLY transactions) and the vault reader; the model gets no tools
// and cannot write anything. The server picks the context deterministically
// instead of letting a small model call tools, which 7-8B models do unreliably.

export interface AskLoaders {
  /** Read-only data blocks about the athlete. A failing block is skipped. */
  blocks(date?: string): Promise<ContextBlock[]>;
  /** Sports-science notes matching the question terms; [] if no vault. */
  vault(
    terms: string[],
    /** Coach (MZY-667): keep only lines with a recorded source, so the 8 slots are not spent on lines that cannot be evidence. */
    opts?: { requireSource?: boolean },
  ): Promise<VaultExcerpt[]>;
}

export interface AskResult extends AskAnswer {
  model: string;
  durationMs: number;
  contextChars: number;
}

const MODEL_TIMEOUT_MS = 120_000;

async function tryBlock(
  title: string,
  load: () => Promise<string>,
): Promise<ContextBlock | null> {
  try {
    return { title, text: await load() };
  } catch (err) {
    logger.warn('ask: context block unavailable', {
      block: title,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/** ISO date n days before `date` (or before today when no date was sent). */
function daysAgo(date: string | undefined, n: number): string {
  const d = date ? new Date(`${date}T12:00:00Z`) : new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

const MAX_EXCERPTS = 8;
const MAX_PER_PAGE = 2;

/** Add the usable lines of `matches` to `out` (at most 2 per page, 8 in all); the sources come from each line's citations. */
function collectLines(
  matches: VaultMatch[],
  out: VaultExcerpt[],
  perPage: Map<string, number>,
  books: BookIndex,
  requireSource: boolean,
  fromPage: Map<string, CoachSource[]>,
): void {
  for (const m of matches) {
    if (out.length >= MAX_EXCERPTS) return;
    const n = perPage.get(m.page) ?? 0;
    if (n >= MAX_PER_PAGE || m.text.length < 25) continue;
    const sources = sourcesFor(m.page, m.text, books, fromPage.get(m.page));
    if (requireSource && sources.length === 0) continue;
    perPage.set(m.page, n + 1);
    out.push({ page: m.page, text: m.text, sources });
  }
}

/** Up to 8 matching lines of curated pages, each with the works its citations name; [] when no vault is configured. */
async function searchExcerpts(
  terms: string[],
  requireSource: boolean,
): Promise<VaultExcerpt[]> {
  const out: VaultExcerpt[] = [];
  const perPage = new Map<string, number>();
  const fromPage = new Map<string, CoachSource[]>();
  try {
    const books = await loadBookIndex();
    for (const term of terms) {
      // Curated pages only (`wiki/`); the raw inputs stay out of answers.
      const matches = await searchVault(term, requireSource ? 40 : 8, 'wiki');
      for (const m of matches)
        if (!fromPage.has(m.page))
          fromPage.set(m.page, await pageSources(m.page, books));
      collectLines(matches, out, perPage, books, requireSource, fromPage);
      if (out.length >= MAX_EXCERPTS) break;
    }
  } catch {
    return []; // no vault configured on this machine
  }
  return out;
}

export const defaultLoaders: AskLoaders = {
  async blocks(date) {
    const today = date ?? new Date().toISOString().slice(0, 10);
    // Tables become labelled lines (lib/askContext.ts): small models misread wide tables.
    const lines = (load: () => Promise<string>) => async () =>
      tablesToLines(await load());
    const got = await Promise.all([
      tryBlock('data freshness', async () =>
        freshnessNotes(await dataFreshness(), today),
      ),
      tryBlock(
        'weekly plan',
        lines(() => weeklyPlan(date)),
      ),
      tryBlock('wellness by day (newest first)', async () =>
        catalogLines('fct_wellness_daily', await wellnessRows(undefined, 14)),
      ),
      tryBlock(
        'training summary (last 28 days)',
        lines(() => trainingSummary(daysAgo(date, 28), date)),
      ),
      tryBlock(
        'latest runs',
        lines(() => recentRuns(5)),
      ),
      tryBlock('illness (active or in the last 28 days)', () =>
        illnessContext(date),
      ),
      tryBlock(
        'race predictions: latest week and change',
        lines(() => racePredictionChanges()),
      ),
    ]);
    return got.filter((b): b is ContextBlock => b !== null);
  },
  vault: (terms, opts) => searchExcerpts(terms, opts?.requireSource === true),
};

/** The completion client for Ask: AGON_ASK_MODEL overrides the shared model. */
export function askClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): { client: LlmCompletionClient; model: string } {
  const config = completionConfigFromEnv(env);
  const model = env.AGON_ASK_MODEL?.trim() || config.model;
  return { client: getCompletionClient({ ...config, model }), model };
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () =>
        reject(new Error(`ask: model did not answer within ${ms / 1000} s`)),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export async function answerQuestion(
  req: { question: string; date?: string },
  deps: {
    client: LlmCompletionClient;
    model: string;
    loaders?: AskLoaders;
    timeoutMs?: number;
  },
): Promise<AskResult> {
  const started = Date.now();
  const loaders = deps.loaders ?? defaultLoaders;
  const [blocks, excerpts] = await Promise.all([
    loaders.blocks(req.date),
    loaders.vault(questionTerms(req.question)),
  ]);
  const { text, contextChars } = buildAskInput({
    question: req.question,
    date: req.date,
    blocks,
    excerpts,
  });
  const answer = await withTimeout(
    deps.client.complete({
      prompt: askPrompt,
      input: text,
      schema: askAnswerSchema,
    }),
    deps.timeoutMs ?? MODEL_TIMEOUT_MS,
  );
  return {
    ...answer,
    model: deps.model,
    durationMs: Date.now() - started,
    contextChars,
  };
}
