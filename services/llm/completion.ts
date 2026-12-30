import type { z } from 'zod';
import type { PromptTemplate } from './prompts/types';
import type { TokenUsage } from '@/services/claudeHost/protocol';
import { AnthropicCompletionClient } from './adapters/anthropicCompletion';
import { ClaudeCliCompletionClient } from './adapters/claudeCliCompletion';
import { OllamaCompletionClient } from './adapters/ollamaCompletion';

// The structured-completion boundary (CLAUDE.md "Model Portability — No LLM
// Lock-In", rule 2). A single provider-abstraction interface: callers hand it a
// versioned prompt template, an input string, and OUR OWN zod schema; the client
// returns a value validated against that schema. Validation happens HERE, not via
// any provider's structured-output feature — so swapping providers can never
// change the shape we accept. Swapping is: set env + (if new provider) add one
// adapter file behind this interface. Never a refactor.

/** Token counts of one call (MZY-764); the wire type of the Claude host service. Numbers only. */
export type { TokenUsage };

export interface StructuredCompletionRequest<
  S extends z.ZodTypeAny = z.ZodTypeAny,
> {
  /** The versioned prompt template (system + user framing). */
  prompt: PromptTemplate;
  /** The user content to parse — a voice-note transcript. */
  input: string;
  /** OUR schema; the returned value is `schema.parse`d before it reaches you. */
  schema: S;
  /**
   * Called with the token counts the provider reported, as soon as they are known and
   * BEFORE the answer is validated: a reply our schema rejects still used tokens. Never
   * called when the provider reports none. Numbers only (MZY-764).
   */
  onUsage?: (usage: TokenUsage) => void;
}

export interface LlmCompletionClient {
  complete<S extends z.ZodTypeAny>(
    req: StructuredCompletionRequest<S>,
  ): Promise<z.output<S>>;
}

export interface CompletionClientConfig {
  provider: string;
  model: string;
  /** Required by the hosted `anthropic` provider (voice-note parsing only); `claude-cli` needs none. */
  apiKey?: string;
  /** Optional override, e.g. an AI-gateway or self-hosted base URL. */
  baseUrl?: string;
  /** Ollama request timeout in ms (default 300000). Env: AGON_LLM_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Claude host service (MZY-668) for the claude-cli provider: base URL and shared secret. */
  claudeHostUrl?: string;
  claudeHostSecret?: string;
}

/**
 * Read the completion config from env. Only provider + model are required — the
 * API key is optional because the `claude-cli` provider runs on the owner's
 * Claude subscription through the host service and needs none; the hosted `anthropic` adapter enforces its
 * own key requirement at construction.
 */
export function completionConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): CompletionClientConfig {
  const provider = env.AGON_LLM_PROVIDER;
  const model = env.AGON_LLM_MODEL;
  if (!provider || !model) {
    throw new Error(
      'llm completion: AGON_LLM_PROVIDER and AGON_LLM_MODEL must be set',
    );
  }
  return {
    provider,
    model,
    apiKey: env.AGON_LLM_API_KEY || undefined,
    baseUrl: env.AGON_LLM_BASE_URL || undefined,
    timeoutMs:
      Number(env.AGON_LLM_TIMEOUT_MS) > 0
        ? Number(env.AGON_LLM_TIMEOUT_MS)
        : undefined,
    claudeHostUrl: env.AGON_CLAUDE_HOST_URL?.trim() || undefined,
    claudeHostSecret: env.AGON_CLAUDE_HOST_SECRET?.trim() || undefined,
  };
}

/**
 * The configured completion client. `claude-cli` (subscription, no API credits)
 * and `anthropic` (hosted API) ship today; adding a provider is one `case` + one
 * adapter file. Tests never call this — they inject a FakeCompletionClient.
 */
export function getCompletionClient(
  config: CompletionClientConfig = completionConfigFromEnv(),
): LlmCompletionClient {
  switch (config.provider) {
    case 'claude-cli':
      return new ClaudeCliCompletionClient(config);
    case 'anthropic':
      return new AnthropicCompletionClient(config);
    case 'ollama':
      return new OllamaCompletionClient(config);
    default:
      throw new Error(
        `llm completion: unsupported AGON_LLM_PROVIDER '${config.provider}' ` +
          `(add an adapter in services/llm/adapters/ and a case here)`,
      );
  }
}
