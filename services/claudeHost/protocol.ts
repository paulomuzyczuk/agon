import { z } from 'zod';

// The wire contract between the app and the Claude host service (MZY-668). Both
// sides import this file, so the request the app can build and the request the
// service accepts cannot drift. The shape is deliberately narrow: a model alias,
// a system prompt and one user turn. There is no field for tools, MCP, a working
// directory, flags or an environment, so nothing the app (or text inside a Coach
// excerpt) sends can widen what the `claude` child may do.

/** A Claude Code model alias (`haiku`, `sonnet`, `opus`) or a pinned id. Never starts with "-". */
export const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\-[\]]{0,63}$/;

export const MAX_SYSTEM_CHARS = 60_000;
export const MAX_USER_CHARS = 100_000;
/** Request body ceiling in bytes; comfortably above the two prompt caps in UTF-8. */
export const MAX_BODY_BYTES = 400_000;

export const completeRequestSchema = z
  .object({
    model: z.string().regex(MODEL_PATTERN),
    system: z.string().min(1).max(MAX_SYSTEM_CHARS),
    user: z.string().min(1).max(MAX_USER_CHARS),
  })
  .strict();
export type CompleteRequest = z.infer<typeof completeRequestSchema>;

/**
 * Token counts of one completion (MZY-764): numbers only, nothing else about the call.
 * The CLI's cost field is NOT here on purpose (see below). The ceiling rejects an absurd
 * value rather than storing it; no real answer comes near it.
 */
export const TOKEN_CEILING = 1_000_000_000;
const tokenCount = z.number().int().min(0).max(TOKEN_CEILING);
export const tokenUsageSchema = z
  .object({
    inputTokens: tokenCount,
    outputTokens: tokenCount,
    cacheReadTokens: tokenCount,
    cacheCreationTokens: tokenCount,
  })
  .strict();
export type TokenUsage = z.infer<typeof tokenUsageSchema>;

/**
 * What the service returns. `result` is the model's text; `usage` is the token counts the
 * CLI reported, absent when it reported none (an older service never sends it). The CLI's
 * cost field is an estimate and is dropped here on purpose: nothing downstream may show it
 * as spend.
 */
export const completeReplySchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    result: z.string(),
    usage: tokenUsageSchema.optional(),
  }),
  z.object({
    ok: z.literal(false),
    kind: z.enum([
      'usage_limit',
      'not_subscription',
      'busy',
      'timeout',
      'failed',
    ]),
    message: z.string(),
    /** Unix seconds when the usage window reopens, when the CLI said so. */
    resetsAt: z.number().int().positive().optional(),
  }),
]);
export type CompleteReply = z.infer<typeof completeReplySchema>;

export const statusReplySchema = z.object({
  loggedIn: z.boolean(),
  authMethod: z.string().nullable(),
});
export type StatusReply = z.infer<typeof statusReplySchema>;

/** Subscription login, and only that: `claude.ai` is the OAuth login; an API key reports another method. */
export const isSubscriptionLogin = (s: StatusReply): boolean =>
  s.loggedIn && s.authMethod === 'claude.ai';
