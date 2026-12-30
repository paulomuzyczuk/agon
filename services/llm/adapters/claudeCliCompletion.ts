import { z } from 'zod';
import type {
  CompletionClientConfig,
  LlmCompletionClient,
  StructuredCompletionRequest,
} from '../completion';
import { extractJson } from '../json';
import {
  completeReplySchema,
  statusReplySchema,
  type CompleteReply,
  type CompleteRequest,
  type StatusReply,
} from '@/services/claudeHost/protocol';

// Completion on the owner's Claude subscription (MZY-668), through the Claude host
// service. This adapter no longer spawns `claude`: the CLI and its login stay on
// the host, outside the app container, so the app holds no subscription credential
// and cannot start a child with tools, MCP servers or the owner's settings. It only
// sends a model alias, a system prompt and one user turn over an authenticated
// loopback/bridge connection (services/claudeHost/). Structured output is still OUR
// contract: JSON asked for in the prompt, validated with the caller's zod schema.
//
// One call, no retry, no fallback: a failure (including the plan's usage limit) is
// thrown to the caller and shown; it never moves to another model or to the API.
// The CLI's cost estimate does not cross the wire, so nothing here can show it as spend.

export interface ClaudeHostEndpoint {
  url: string;
  secret: string;
}

const DEFAULT_TIMEOUT_MS = 130_000;

/** The plan's usage limit; the message is what the athlete reads. */
export class ClaudeUsageLimitError extends Error {
  constructor(resetsAt?: number) {
    super(
      resetsAt
        ? `Claude usage limit reached until ${new Date(resetsAt * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`
        : 'Claude usage limit reached',
    );
    this.name = 'ClaudeUsageLimitError';
  }
}

export class ClaudeHostError extends Error {
  constructor(
    message: string,
    readonly kind: 'not_subscription' | 'unreachable' | 'rejected' | 'other',
  ) {
    super(message);
    this.name = 'ClaudeHostError';
  }
}

export type ClaudeHostCaller = (req: CompleteRequest) => Promise<CompleteReply>;

function authHeaders(e: ClaudeHostEndpoint): Record<string, string> {
  return { authorization: `Bearer ${e.secret}` };
}

const join = (e: ClaudeHostEndpoint, p: string): string =>
  `${e.url.replace(/\/+$/, '')}${p}`;

export function httpClaudeHostCaller(
  e: ClaudeHostEndpoint,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): ClaudeHostCaller {
  return async (req) => {
    let res: Response;
    try {
      res = await fetch(join(e, '/v1/complete'), {
        method: 'POST',
        headers: { ...authHeaders(e), 'content-type': 'application/json' },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new ClaudeHostError(
        `claude host: could not reach the service (${err instanceof Error ? err.message : 'error'})`,
        'unreachable',
      );
    }
    if (res.status === 401)
      throw new ClaudeHostError(
        'claude host: the service rejected the shared secret',
        'rejected',
      );
    if (!res.ok)
      throw new ClaudeHostError(
        `claude host: the service answered HTTP ${res.status}`,
        'other',
      );
    return completeReplySchema.parse(await res.json());
  };
}

/**
 * `claude auth status` is a CLI spawn on the host and occasionally takes ~2 s under load
 * (seen on the tower, 2026-12-30): at 1.5 s the picker flipped every Claude model to
 * "not reachable" and a send was refused. The service itself allows 15 s for the spawn.
 */
export const STATUS_TIMEOUT_MS = 8000;

/** The login the host reports: the model is offered only for a subscription login. */
export async function fetchClaudeHostStatus(
  e: ClaudeHostEndpoint,
  timeoutMs = STATUS_TIMEOUT_MS,
): Promise<StatusReply> {
  const res = await fetch(join(e, '/v1/status'), {
    headers: authHeaders(e),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 401)
    throw new ClaudeHostError(
      'claude host: the service rejected the shared secret',
      'rejected',
    );
  if (!res.ok)
    throw new ClaudeHostError(`claude host: HTTP ${res.status}`, 'other');
  return statusReplySchema.parse(await res.json());
}

function throwFailure(reply: Extract<CompleteReply, { ok: false }>): never {
  if (reply.kind === 'usage_limit')
    throw new ClaudeUsageLimitError(reply.resetsAt);
  if (reply.kind === 'not_subscription')
    throw new ClaudeHostError(
      `claude host: ${reply.message}`,
      'not_subscription',
    );
  throw new ClaudeHostError(
    `claude host: ${reply.kind}: ${reply.message}`,
    'other',
  );
}

export class ClaudeCliCompletionClient implements LlmCompletionClient {
  private readonly model: string;
  private readonly call: ClaudeHostCaller;

  constructor(config: CompletionClientConfig, call?: ClaudeHostCaller) {
    this.model = config.model;
    if (call) {
      this.call = call;
      return;
    }
    if (!config.claudeHostUrl || !config.claudeHostSecret)
      throw new Error(
        'claude-cli: set AGON_CLAUDE_HOST_URL and AGON_CLAUDE_HOST_SECRET (the Claude host service, docs/self-hosting/coach.md)',
      );
    this.call = httpClaudeHostCaller(
      { url: config.claudeHostUrl, secret: config.claudeHostSecret },
      config.timeoutMs,
    );
  }

  async complete<S extends z.ZodTypeAny>(
    req: StructuredCompletionRequest<S>,
  ): Promise<z.output<S>> {
    const reply = await this.call({
      model: this.model,
      system: req.prompt.system,
      user: req.prompt.buildUser(req.input),
    });
    if (!reply.ok) throwFailure(reply);
    if (reply.usage) req.onUsage?.(reply.usage);
    // Validate the model's JSON against the caller's schema, same boundary as every adapter.
    return req.schema.parse(extractJson(reply.result));
  }
}
