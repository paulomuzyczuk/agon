import type { VaultExcerpt } from '@/lib/ask';
import {
  buildCoachInput,
  COACH_DATA_BUDGET_DIET_CHARS,
  searchTerms,
  threadTitle,
  unsupportedNumbers,
  validSources,
  NO_SOURCE_REPLY,
  withheldReply,
  type ChatTurn,
  type CoachMessage,
  type CoachMessageRequest,
} from '@/lib/coach';
import type { ModelEntry, ModelStatus } from '@/lib/coachModels';
import { wantsDiet } from '@/lib/coachDiet';
import { focusSlot } from '@/lib/coachNutrients';
import {
  coachAnswerSchema,
  proposalDroppedNote,
  validateProposal,
  type StoredProposal,
} from '@/lib/coachProposal';
import {
  loadCoachContext,
  type CoachContext,
  type CoachContextLoader,
} from '@/services/coachContext';
import { storeProposal } from '@/services/coachProposals';
import { defaultLoaders, withTimeout, type AskLoaders } from '@/services/ask';
import {
  addUserMessage,
  createThread,
  finishAssistantMessage,
  getMessages,
  remoteAnswersThisMonth,
  startAssistantMessage,
  threadExists,
  type AssistantStart,
} from '@/services/coachStore';
import {
  completionConfigFor,
  listModels,
  type ModelProbes,
} from '@/services/coachModels';
import { getCompletionClient, type LlmCompletionClient } from '@/services/llm';
import {
  ClaudeHostError,
  ClaudeUsageLimitError,
} from '@/services/llm/adapters/claudeCliCompletion';
import { leonidasPrompt } from '@/services/llm/prompts';
import { recordUsage } from '@/services/coachUsage';
import type { TokenUsage } from '@/services/llm/completion';
import { logger } from '@/services/logger';

// Leonidas (MZY-661, MZY-663): one question in a thread, one answer from book and paper
// excerpts and the athlete's own data, written by the model the athlete picked
// for THIS answer. It may carry a proposed plan change; it never makes one.
//
// The rules that matter, all enforced here and tested:
//  - exactly one model is called, the one named in the request. A failure is
//    recorded and reported; there is no retry on another model, ever. A remote
//    model is therefore only reached when the athlete picked it.
//  - the reply row is written before the call, so a remote attempt is counted
//    (and capped) even if it never returns.
//  - with no excerpt that has a recorded source, no model is called at all.
//  - only source excerpts, the typed questions, the conversation and the bounded data
//    blocks of lib/coachContext.ts are sent; with a remote model that is the trust
//    boundary, crossed only because the athlete picked that model for this answer.
//  - a proposal is stored as pending and changes nothing; Apply is a separate request
//    (services/coachProposals.ts).

const MODEL_TIMEOUT_MS = 120_000;

export class CoachError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Set once the thread exists, so the client can reload it after a failure. */
    readonly threadId?: string,
  ) {
    super(message);
  }
}

export interface CoachDeps {
  env?: Record<string, string | undefined>;
  probes?: ModelProbes;
  loaders?: Pick<AskLoaders, 'vault'>;
  /** The athlete's data for this question; defaults to the database. */
  context?: CoachContextLoader;
  clientFor?: (e: ModelEntry) => LlmCompletionClient;
  timeoutMs?: number;
  remoteCap?: number | null;
  now?: Date;
}

export interface CoachReply {
  threadId: string;
  messages: CoachMessage[];
}

async function pickModel(id: string, deps: CoachDeps): Promise<ModelStatus> {
  const { models } = await listModels(deps.env ?? process.env, deps.probes);
  const model = models.find((m) => m.id === id);
  if (!model)
    throw new CoachError(
      400,
      `coach: model '${id}' is not in the server's model list`,
    );
  if (!model.available)
    throw new CoachError(
      409,
      `coach: ${model.id} is not available: ${model.reason}`,
    );
  return model;
}

function describeFailure(err: unknown): { status: number; message: string } {
  // The plan's usage limit is shown as it is and never retried (MZY-668).
  if (err instanceof ClaudeUsageLimitError)
    return { status: 429, message: err.message };
  if (err instanceof ClaudeHostError && err.kind === 'not_subscription')
    return { status: 409, message: 'not signed in with a Claude subscription' };
  const text = err instanceof Error ? err.message : String(err);
  if (
    err instanceof ClaudeHostError ||
    /fetch failed|ECONNREFUSED|ollama completion|did not answer|ENOENT/i.test(
      text,
    )
  )
    return { status: 503, message: 'the model is not reachable right now' };
  return {
    status: 502,
    message: 'the model returned an answer that could not be used',
  };
}

interface ModelResult {
  outcome: 'answered' | 'withheld';
  content: string;
  sources: string[];
  proposal: StoredProposal | null;
}

async function runModel(args: {
  model: ModelStatus;
  question: string;
  history: ChatTurn[];
  excerpts: VaultExcerpt[];
  context: CoachContext;
  deps: CoachDeps;
  /** Receives the token counts as soon as the model reports them, even if the answer is then unusable. */
  onUsage: (u: TokenUsage) => void;
}): Promise<ModelResult> {
  const { model, question, history, excerpts, context, deps, onUsage } = args;
  const { text, excerptsSent, dataSent } = buildCoachInput({
    question,
    history,
    excerpts,
    blocks: context.blocks,
    today: context.today,
    dataBudget: context.diet ? COACH_DATA_BUDGET_DIET_CHARS : undefined,
  });
  const client = (
    deps.clientFor ??
    ((e) => getCompletionClient(completionConfigFor(e, deps.env)))
  )(model);
  const raw = await withTimeout(
    client.complete({
      prompt: leonidasPrompt,
      input: text,
      schema: coachAnswerSchema,
      onUsage,
    }),
    deps.timeoutMs ?? MODEL_TIMEOUT_MS,
  );
  const supporting = [
    ...excerptsSent.map((e) => e.text),
    ...dataSent,
    question,
    ...history.map((t) => t.content),
  ];
  const bad = unsupportedNumbers(raw.answer, supporting);
  if (bad.length > 0)
    return {
      outcome: 'withheld',
      content: withheldReply(bad),
      sources: [],
      proposal: null,
    };

  let content = raw.answer;
  let proposal: StoredProposal | null = null;
  if (raw.proposal) {
    const verdict = validateProposal(raw.proposal, {
      sessions: context.sessions,
      conditions: context.conditions,
      races: context.races,
      today: context.today,
      diet: context.diet,
      excerptsSent,
      supportingTexts: supporting,
    });
    if (verdict.ok) proposal = verdict.proposal;
    else content = `${content}\n\n${proposalDroppedNote(verdict.reason)}`;
  }
  return {
    outcome: 'answered',
    content,
    sources: validSources(raw.sources, excerptsSent),
    proposal,
  };
}

/** Everything that can refuse the request before anything is written or called. */
async function preflight(
  req: CoachMessageRequest,
  deps: CoachDeps,
): Promise<ModelStatus> {
  const model = await pickModel(req.modelId, deps);
  if (req.threadId && !(await threadExists(req.threadId)))
    throw new CoachError(404, 'coach: thread not found');
  const cap = deps.remoteCap ?? null;
  if (
    model.remote &&
    cap !== null &&
    (await remoteAnswersThisMonth(deps.now)) >= cap
  )
    throw new CoachError(
      429,
      `coach: the monthly limit of ${cap} remote answers is reached`,
    );
  return model;
}

async function replyNoSource(
  base: Omit<AssistantStart, 'provider' | 'model' | 'remote'>,
): Promise<void> {
  const id = await startAssistantMessage({
    ...base,
    provider: null,
    model: null,
    remote: null,
  });
  await finishAssistantMessage(id, {
    outcome: 'vault_empty',
    content: NO_SOURCE_REPLY,
  });
}

/** A proposal that cannot be stored is logged, not fatal: the answer is already written. */
async function keepProposal(
  messageId: string,
  proposal: StoredProposal,
): Promise<void> {
  try {
    await storeProposal(messageId, proposal);
  } catch (err) {
    logger.error(
      'coach proposal not stored',
      { route: '/api/coach/messages' },
      err,
    );
  }
}

/** A usage row that cannot be written is logged, not fatal: the answer is already stored. */
async function keepUsage(
  record: Parameters<typeof recordUsage>[0],
): Promise<void> {
  try {
    await recordUsage(record);
  } catch (err) {
    logger.error(
      'coach usage not stored',
      { route: '/api/coach/messages' },
      err,
    );
  }
}

export async function askLeonidas(
  req: CoachMessageRequest,
  deps: CoachDeps = {},
): Promise<CoachReply> {
  const started = Date.now();
  const model = await preflight(req, deps);
  const threadId =
    req.threadId ?? (await createThread(threadTitle(req.question)));
  const history: ChatTurn[] = (await getMessages(threadId))
    .filter((m) => m.role === 'user' || m.outcome === 'answered')
    .map((m) => ({ role: m.role, content: m.content }));
  await addUserMessage(threadId, req.question);

  const excerpts = (
    await (deps.loaders ?? defaultLoaders).vault(
      searchTerms(req.question, history),
      { requireSource: true },
    )
  ).filter((e) => (e.sources ?? []).length > 0);
  const base = {
    threadId,
    promptId: leonidasPrompt.id,
    promptVersion: leonidasPrompt.version,
  };
  if (excerpts.length === 0) {
    await replyNoSource(base);
    return { threadId, messages: await getMessages(threadId) };
  }

  const today = req.date ?? new Date().toISOString().slice(0, 10);
  const context = await (deps.context ?? loadCoachContext)(today, {
    diet: wantsDiet(req.question, history),
    slot: focusSlot(req.question, history),
  });
  const id = await startAssistantMessage({
    ...base,
    provider: model.provider,
    model: model.model,
    remote: model.remote,
  });
  let usage: TokenUsage | undefined;
  const usageRecord = (outcome: 'answered' | 'withheld' | 'failed') => ({
    messageId: id,
    provider: model.provider,
    model: model.model,
    remote: model.remote,
    outcome,
    usage,
    durationMs: Date.now() - started,
  });
  try {
    const done = await runModel({
      model,
      question: req.question,
      history,
      excerpts,
      context,
      deps,
      onUsage: (u) => {
        usage = u;
      },
    });
    await finishAssistantMessage(id, {
      ...done,
      durationMs: Date.now() - started,
    });
    await keepUsage(usageRecord(done.outcome));
    if (done.proposal) await keepProposal(id, done.proposal);
    // Sizes and timing only: the question and the answer are health-adjacent.
    logger.info('coach answered', {
      route: '/api/coach/messages',
      model: model.id,
      remote: model.remote,
      outcome: done.outcome,
      questionChars: req.question.length,
      answerChars: done.content.length,
      proposed: done.proposal !== null,
      durationMs: Date.now() - started,
    });
    return { threadId, messages: await getMessages(threadId) };
  } catch (err) {
    const failure = describeFailure(err);
    await finishAssistantMessage(id, {
      outcome: 'failed',
      error: failure.message,
      durationMs: Date.now() - started,
    });
    await keepUsage(usageRecord('failed'));
    logger.error(
      'coach failed',
      { route: '/api/coach/messages', model: model.id, remote: model.remote },
      err,
    );
    throw new CoachError(failure.status, failure.message, threadId);
  }
}
