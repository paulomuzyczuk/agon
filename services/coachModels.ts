import type { CompletionClientConfig } from '@/services/llm';
import {
  ClaudeHostError,
  fetchClaudeHostStatus,
} from '@/services/llm/adapters/claudeCliCompletion';
import { isSubscriptionLogin } from '@/services/claudeHost/protocol';
import {
  parseModelList,
  withDefault,
  type ModelEntry,
  type ModelStatus,
} from '@/lib/coachModels';

// Which of the configured models can answer right now, and why not when one can't
// (MZY-661). Every probe is cheap, read-only and never calls a model: no tokens are
// spent and nothing is sent to a third party by listing the models.

export interface ModelProbes {
  /** Model names the Ollama server has pulled; null when it did not answer. */
  ollamaModels(baseUrl: string): Promise<string[] | null>;
  /**
   * Why a Claude model cannot answer now, or null when the host service is up and
   * signed in with the subscription. Asked at every listing, and listing happens
   * again at send time, so a login that lapsed after the picker loaded is refused.
   */
  claudeUnavailableReason(
    env: Record<string, string | undefined>,
  ): Promise<string | null>;
}

const PROBE_TIMEOUT_MS = 1500;

export const defaultProbes: ModelProbes = {
  async ollamaModels(baseUrl) {
    try {
      const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/tags`, {
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { models?: { name?: string }[] };
      return (body.models ?? []).map((m) => m.name ?? '').filter(Boolean);
    } catch {
      return null;
    }
  },
  async claudeUnavailableReason(env) {
    const url = env.AGON_CLAUDE_HOST_URL?.trim();
    const secret = env.AGON_CLAUDE_HOST_SECRET?.trim();
    if (!url || !secret)
      return 'the Claude host service is not configured (AGON_CLAUDE_HOST_URL, AGON_CLAUDE_HOST_SECRET)';
    try {
      const status = await fetchClaudeHostStatus({ url, secret });
      return isSubscriptionLogin(status)
        ? null
        : 'not signed in with a Claude subscription';
    } catch (err) {
      return err instanceof ClaudeHostError && err.kind === 'rejected'
        ? 'the Claude host service rejected the shared secret'
        : 'the Claude host service is not reachable';
    }
  },
};

export const ollamaBaseUrl = (
  env: Record<string, string | undefined> = process.env,
): string => env.AGON_LLM_BASE_URL?.trim() || 'http://localhost:11434';

// Ollama lists "qwen2.5:7b"; a bare name means ":latest".
const hasModel = (pulled: string[], model: string): boolean =>
  pulled.includes(model) ||
  (!model.includes(':') && pulled.includes(`${model}:latest`));

async function statusOf(
  e: ModelEntry,
  probes: ModelProbes,
  env: Record<string, string | undefined>,
  ollama: Promise<string[] | null>,
): Promise<Omit<ModelStatus, 'isDefault'>> {
  let reason: string | null = null;
  if (e.provider === 'ollama') {
    const pulled = await ollama;
    if (pulled === null)
      reason = `Ollama is not reachable at ${ollamaBaseUrl(env)}`;
    else if (!hasModel(pulled, e.model))
      reason = `model not pulled in Ollama (ollama pull ${e.model})`;
  } else if (e.provider === 'claude-cli') {
    reason = await probes.claudeUnavailableReason(env);
  }
  return {
    ...e,
    usesSubscription: e.provider === 'claude-cli',
    available: reason === null,
    reason,
  };
}

export async function listModels(
  env: Record<string, string | undefined> = process.env,
  probes: ModelProbes = defaultProbes,
): Promise<{ models: ModelStatus[]; invalid: string[] }> {
  const { entries, invalid } = parseModelList(env);
  // One Ollama round trip however many local entries there are.
  const ollama = entries.some((e) => e.provider === 'ollama')
    ? probes.ollamaModels(ollamaBaseUrl(env))
    : Promise.resolve(null);
  const statuses = await Promise.all(
    entries.map((e) => statusOf(e, probes, env, ollama)),
  );
  return { models: withDefault(statuses), invalid };
}

/**
 * The adapter config for one catalogue entry. Each setting goes only to the
 * provider it belongs to: the Ollama base URL never reaches the Claude host
 * adapter, and AGON_LLM_API_KEY reaches no Coach provider at all.
 */
export function completionConfigFor(
  e: ModelEntry,
  env: Record<string, string | undefined> = process.env,
): CompletionClientConfig {
  const base = { provider: e.provider, model: e.model };
  if (e.provider === 'ollama') return { ...base, baseUrl: ollamaBaseUrl(env) };
  return {
    ...base,
    claudeHostUrl: env.AGON_CLAUDE_HOST_URL?.trim() || undefined,
    claudeHostSecret: env.AGON_CLAUDE_HOST_SECRET?.trim() || undefined,
  };
}
