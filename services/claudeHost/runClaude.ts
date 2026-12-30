import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import {
  isSubscriptionLogin,
  TOKEN_CEILING,
  type CompleteReply,
  type CompleteRequest,
  type StatusReply,
  type TokenUsage,
} from './protocol';
import { assertLockedDown, buildChildEnv, buildClaudeArgs } from './lockdown';

// Runs `claude` for the host service (MZY-668): locked down (lockdown.ts), in an
// empty throwaway directory, with an allow-listed environment, and only while the
// login is the subscription. The process is injectable so the unit lane never
// starts a real `claude`.

export interface ProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export type SpawnClaude = (
  bin: string,
  args: string[],
  opts: {
    cwd: string;
    env: Record<string, string>;
    stdin: string;
    timeoutMs: number;
  },
) => Promise<ProcessResult>;

const OUTPUT_CAP_BYTES = 1_000_000;

export const spawnClaude: SpawnClaude = (bin, args, opts) =>
  new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      env: opts.env as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, opts.timeoutMs);
    child.stdout.on('data', (d: Buffer) => {
      if (stdout.length < OUTPUT_CAP_BYTES) stdout += d.toString();
    });
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < OUTPUT_CAP_BYTES) stderr += d.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`could not start '${bin}': ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.stdin.on('error', () => undefined); // the child may exit before reading
    child.stdin.end(opts.stdin);
  });

export interface RunnerConfig {
  bin: string;
  /** The service's own environment; only the allow-list reaches the child. */
  parentEnv: Record<string, string | undefined>;
  timeoutMs: number;
  spawn?: SpawnClaude;
}

const authStatusSchema = z
  .object({
    loggedIn: z.boolean().optional(),
    authMethod: z.string().optional(),
  })
  .passthrough();

const envelopeSchema = z
  .object({
    is_error: z.boolean().optional(),
    subtype: z.string().optional(),
    result: z.string().optional(),
    api_error_status: z.number().nullable().optional(),
    // Parsed field by field in parseCliUsage: a bad usage block must not sink the answer.
    usage: z.unknown().optional(),
  })
  .passthrough();

const countField = z.number().finite().min(0);

/**
 * The token counts of the CLI's `usage` block (MZY-764), read defensively: the block may be
 * absent, partial (a missing field counts as 0) or hold junk (a non-number field counts as 0,
 * a block with no usable number at all is "not reported"). Only these four numbers are read;
 * every other key (cost, service tier, per-model detail) is ignored and never leaves the service.
 */
export function parseCliUsage(raw: unknown): TokenUsage | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return undefined;
  const o = raw as Record<string, unknown>;
  let seen = false;
  const read = (key: string): number => {
    const v = countField.safeParse(o[key]);
    if (!v.success) return 0;
    seen = true;
    return Math.min(Math.floor(v.data), TOKEN_CEILING);
  };
  const usage = {
    inputTokens: read('input_tokens'),
    outputTokens: read('output_tokens'),
    cacheReadTokens: read('cache_read_input_tokens'),
    cacheCreationTokens: read('cache_creation_input_tokens'),
  };
  return seen ? usage : undefined;
}

/** A fresh empty directory per call: no CLAUDE.md, no project memory key, nothing to read or leave behind. */
async function withEmptyCwd<T>(fn: (cwd: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'agon-claude-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function readAuthStatus(cfg: RunnerConfig): Promise<StatusReply> {
  const run = cfg.spawn ?? spawnClaude;
  const res = await withEmptyCwd((cwd) =>
    run(cfg.bin, ['auth', 'status'], {
      cwd,
      env: buildChildEnv(cfg.parentEnv),
      stdin: '',
      timeoutMs: 15_000,
    }),
  );
  // Logged out the CLI exits non-zero; its stdout may still carry JSON.
  try {
    const parsed = authStatusSchema.parse(JSON.parse(res.stdout));
    return {
      loggedIn: parsed.loggedIn === true,
      authMethod: parsed.authMethod ?? null,
    };
  } catch {
    return { loggedIn: false, authMethod: null };
  }
}

const LIMIT_RE =
  /usage limit|limit reached|rate.?limit|quota|overloaded_usage/i;

/** The reset time the CLI appends to a usage-limit message as `|<unix seconds>`, if any. */
export function parseResetsAt(text: string): number | undefined {
  const m = /\|(\d{9,11})\b/.exec(text);
  return m ? Number(m[1]) : undefined;
}

function parseEnvelope(stdout: string): z.infer<typeof envelopeSchema> | null {
  try {
    return envelopeSchema.parse(JSON.parse(stdout));
  } catch {
    return null;
  }
}

function usageLimitReply(
  env: z.infer<typeof envelopeSchema> | null,
  stderr: string,
): CompleteReply | null {
  const text = `${env?.result ?? ''} ${stderr}`;
  const limited =
    env?.api_error_status === 429 || (!!env?.is_error && LIMIT_RE.test(text));
  return limited
    ? {
        ok: false,
        kind: 'usage_limit',
        message: 'Claude usage limit reached',
        resetsAt: parseResetsAt(text),
      }
    : null;
}

export function interpretOutput(res: ProcessResult): CompleteReply {
  if (res.timedOut)
    return { ok: false, kind: 'timeout', message: 'claude timed out' };
  const env = parseEnvelope(res.stdout);
  const limit = usageLimitReply(env, res.stderr);
  if (limit) return limit;
  if (res.code !== 0 || !env || env.is_error || !env.result)
    return {
      ok: false,
      kind: 'failed',
      message: `claude failed (exit ${res.code}, ${env?.subtype ?? 'no result'})`,
    };
  const usage = parseCliUsage(env.usage);
  return usage
    ? { ok: true, result: env.result, usage }
    : { ok: true, result: env.result };
}

/** One completion. The login is checked again here, at send time, never trusted from an earlier listing. */
export async function runCompletion(
  cfg: RunnerConfig,
  req: CompleteRequest,
): Promise<CompleteReply> {
  const status = await readAuthStatus(cfg);
  if (!isSubscriptionLogin(status))
    return {
      ok: false,
      kind: 'not_subscription',
      message: 'not signed in with a Claude subscription',
    };
  const args = buildClaudeArgs({ model: req.model, system: req.system });
  assertLockedDown(args);
  const run = cfg.spawn ?? spawnClaude;
  const res = await withEmptyCwd((cwd) =>
    run(cfg.bin, args, {
      cwd,
      env: buildChildEnv(cfg.parentEnv),
      stdin: req.user,
      timeoutMs: cfg.timeoutMs,
    }),
  );
  return interpretOutput(res);
}
