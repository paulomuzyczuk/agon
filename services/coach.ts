import { askAnswerSchema, type VaultExcerpt } from '@/lib/ask';
import {
  buildCoachInput,
  searchTerms,
  threadTitle,
  unsupportedNumbers,
  validSources,
  VAULT_EMPTY_REPLY,
  withheldReply,
  type ChatTurn,
  type CoachMessage,
  type CoachMessageRequest,
} from '@/lib/coach';
import type { ModelEntry, ModelStatus } from '@/lib/coachModels';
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
import { completionConfigFor, listModels, type ModelProbes } from '@/services/coachModels';
import { getCompletionClient, type LlmCompletionClient } from '@/services/llm';
import { leonidasPrompt } from '@/services/llm/prompts';
import { logger } from '@/services/logger';

// Leonidas 1/3 (MZY-661): one question in a thread, one answer from the sports-
// science vault, written by the model the athlete picked for THIS answer.
//
// The rules that matter, all enforced here and tested:
//  - exactly one model is called, the one named in the request. A failure is
//    recorded and reported; there is no retry on another model, ever. A remote
//    model is therefore only reached when the athlete picked it.
//  - the reply row is written before the call, so a remote attempt is counted
//    (and capped) even if it never returns.
//  - with no vault page on the question, no model is called at all.
//  - only vault pages, the typed questions and the conversation are sent.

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
  if (!model) throw new CoachError(400, `coach: model '${id}' is not in the server's model list`);
  if (!model.available) throw new CoachError(409, `coach: ${model.id} is not available: ${model.reason}`);
  return model;
}

function describeFailure(err: unknown): { status: number; message: string } {
  const text = err instanceof Error ? err.message : String(err);
  if (/fetch failed|ECONNREFUSED|ollama completion|did not answer|ENOENT/i.test(text))
    return { status: 503, message: 'the model is not reachable right now' };
  return { status: 502, message: 'the model returned an answer that could not be used' };
}

async function runModel(args: {
  model: ModelStatus;
  question: string;
  history: ChatTurn[];
  excerpts: VaultExcerpt[];
  deps: CoachDeps;
}) {
  const { model, question, history, excerpts, deps } = args;
  const { text, excerptsSent } = buildCoachInput({ question, history, excerpts });
  const client = (deps.clientFor ?? ((e) => getCompletionClient(completionConfigFor(e, deps.env))))(model);
  const raw = await withTimeout(
    client.complete({ prompt: leonidasPrompt, input: text, schema: askAnswerSchema }),
    deps.timeoutMs ?? MODEL_TIMEOUT_MS,
  );
  const supporting = [...excerptsSent.map((e) => e.text), question, ...history.map((t) => t.content)];
  const bad = unsupportedNumbers(raw.answer, supporting);
  if (bad.length > 0) return { outcome: 'withheld' as const, content: withheldReply(bad), sources: [] };
  return {
    outcome: 'answered' as const,
    content: raw.answer,
    sources: validSources(raw.sources, excerptsSent),
  };
}

/** Everything that can refuse the request before anything is written or called. */
async function preflight(req: CoachMessageRequest, deps: CoachDeps): Promise<ModelStatus> {
  const model = await pickModel(req.modelId, deps);
  if (req.threadId && !(await threadExists(req.threadId))) throw new CoachError(404, 'coach: thread not found');
  const cap = deps.remoteCap ?? null;
  if (model.remote && cap !== null && (await remoteAnswersThisMonth(deps.now)) >= cap)
    throw new CoachError(429, `coach: the monthly limit of ${cap} remote answers is reached`);
  return model;
}

async function replyVaultEmpty(base: Omit<AssistantStart, 'provider' | 'model' | 'remote'>): Promise<void> {
  const id = await startAssistantMessage({ ...base, provider: null, model: null, remote: null });
  await finishAssistantMessage(id, { outcome: 'vault_empty', content: VAULT_EMPTY_REPLY });
}

export async function askLeonidas(req: CoachMessageRequest, deps: CoachDeps = {}): Promise<CoachReply> {
  const started = Date.now();
  const model = await preflight(req, deps);
  const threadId = req.threadId ?? (await createThread(threadTitle(req.question)));
  const history: ChatTurn[] = (await getMessages(threadId))
    .filter((m) => m.role === 'user' || m.outcome === 'answered')
    .map((m) => ({ role: m.role, content: m.content }));
  await addUserMessage(threadId, req.question);

  const excerpts = await (deps.loaders ?? defaultLoaders).vault(searchTerms(req.question, history));
  const base = { threadId, promptId: leonidasPrompt.id, promptVersion: leonidasPrompt.version };
  if (excerpts.length === 0) {
    await replyVaultEmpty(base);
    return { threadId, messages: await getMessages(threadId) };
  }

  const id = await startAssistantMessage({
    ...base,
    provider: model.provider,
    model: model.model,
    remote: model.remote,
  });
  try {
    const done = await runModel({ model, question: req.question, history, excerpts, deps });
    await finishAssistantMessage(id, { ...done, durationMs: Date.now() - started });
    // Sizes and timing only: the question and the answer are health-adjacent.
    logger.info('coach answered', {
      route: '/api/coach/messages',
      model: model.id,
      remote: model.remote,
      outcome: done.outcome,
      questionChars: req.question.length,
      answerChars: done.content.length,
      durationMs: Date.now() - started,
    });
    return { threadId, messages: await getMessages(threadId) };
  } catch (err) {
    const failure = describeFailure(err);
    await finishAssistantMessage(id, { outcome: 'failed', error: failure.message, durationMs: Date.now() - started });
    logger.error('coach failed', { route: '/api/coach/messages', model: model.id, remote: model.remote }, err);
    throw new CoachError(failure.status, failure.message, threadId);
  }
}
