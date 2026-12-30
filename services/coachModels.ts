import { access } from 'node:fs/promises';
import path from 'node:path';
import type { CompletionClientConfig } from '@/services/llm';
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
  hasApiKey(): boolean;
  claudeCliInstalled(bin: string): Promise<boolean>;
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
  hasApiKey: () => !!process.env.AGON_LLM_API_KEY?.trim(),
  async claudeCliInstalled(bin) {
    const candidates = bin.includes('/')
      ? [bin]
      : (process.env.PATH ?? '')
          .split(path.delimiter)
          .map((d) => path.join(d, bin));
    for (const c of candidates) {
      try {
        await access(c);
        return true;
      } catch {
        // keep looking
      }
    }
    return false;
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
  } else if (e.provider === 'anthropic') {
    if (!probes.hasApiKey()) reason = 'no API key configured on the server';
  } else if (e.provider === 'claude-cli') {
    const bin = env.AGON_LLM_CLAUDE_BIN?.trim() || 'claude';
    if (!(await probes.claudeCliInstalled(bin)))
      reason = 'the claude CLI is not installed on the server';
  }
  return { ...e, available: reason === null, reason };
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
 * The adapter config for one catalogue entry. Each credential goes only to the
 * provider it belongs to: the Ollama base URL must never reach the hosted API
 * adapter (where `baseUrl` means a gateway), and the API key never to Ollama.
 */
export function completionConfigFor(
  e: ModelEntry,
  env: Record<string, string | undefined> = process.env,
): CompletionClientConfig {
  const base = { provider: e.provider, model: e.model };
  if (e.provider === 'ollama') return { ...base, baseUrl: ollamaBaseUrl(env) };
  if (e.provider === 'anthropic')
    return { ...base, apiKey: env.AGON_LLM_API_KEY?.trim() || undefined };
  return { ...base, claudeBin: env.AGON_LLM_CLAUDE_BIN?.trim() || undefined };
}
