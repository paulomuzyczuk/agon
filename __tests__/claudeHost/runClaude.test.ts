import { existsSync } from 'node:fs';
import {
  interpretOutput,
  parseResetsAt,
  readAuthStatus,
  runCompletion,
  type ProcessResult,
  type SpawnClaude,
} from '@/services/claudeHost/runClaude';

const done = (over: Partial<ProcessResult> = {}): ProcessResult => ({
  code: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  ...over,
});
const envelope = (o: object) => JSON.stringify({ type: 'result', ...o });
const subscription = envelope({ loggedIn: true, authMethod: 'claude.ai' });

/** A fake `claude`: answers `auth status` with `auth`, and records the completion call. */
function fake(auth: string, completion: ProcessResult) {
  const calls: {
    args: string[];
    cwd: string;
    env: Record<string, string>;
    stdin: string;
  }[] = [];
  const spawn: SpawnClaude = async (_bin, args, opts) => {
    calls.push({ args, cwd: opts.cwd, env: opts.env, stdin: opts.stdin });
    return args[0] === 'auth' ? done({ stdout: auth }) : completion;
  };
  return { calls, spawn };
}

const parentEnv = {
  PATH: '/usr/bin',
  HOME: '/home/zz',
  ANTHROPIC_API_KEY: 'zz-dummy-key',
  AGON_LLM_API_KEY: 'zz-llm',
};
const req = { model: 'haiku', system: 'zz system', user: 'zz question' };

describe('runCompletion', () => {
  it('runs a locked-down child in an empty temp dir that is removed afterwards, with the allow-listed env', async () => {
    const f = fake(
      subscription,
      done({ stdout: envelope({ result: 'PONG' }) }),
    );
    const out = await runCompletion(
      { bin: 'claude', parentEnv, timeoutMs: 1000, spawn: f.spawn },
      req,
    );
    expect(out).toEqual({ ok: true, result: 'PONG' });
    const call = f.calls.at(-1)!;
    expect(call.args).toContain('--strict-mcp-config');
    expect(call.args).not.toContain('--bare');
    expect(call.args).not.toContain('zz question'); // stdin, not argv
    expect(call.stdin).toBe('zz question');
    expect(call.env).toEqual({ PATH: '/usr/bin', HOME: '/home/zz' });
    expect(call.cwd).not.toBe(process.cwd());
    expect(existsSync(call.cwd)).toBe(false);
  });

  it('refuses at send time when the login is not the subscription, without starting the model call', async () => {
    for (const auth of [
      envelope({ loggedIn: true, authMethod: 'apiKey' }),
      envelope({ loggedIn: false }),
      'not json',
    ]) {
      const f = fake(auth, done({ stdout: envelope({ result: 'x' }) }));
      const out = await runCompletion(
        { bin: 'claude', parentEnv, timeoutMs: 1000, spawn: f.spawn },
        req,
      );
      expect(out).toMatchObject({ ok: false, kind: 'not_subscription' });
      expect(f.calls.every((c) => c.args[0] === 'auth')).toBe(true);
    }
  });

  it('reports the usage limit with its reset time and does not retry', async () => {
    const f = fake(
      subscription,
      done({
        code: 1,
        stdout: envelope({
          is_error: true,
          result: 'Claude AI usage limit reached|1798804800',
        }),
      }),
    );
    const out = await runCompletion(
      { bin: 'claude', parentEnv, timeoutMs: 1000, spawn: f.spawn },
      req,
    );
    expect(out).toEqual({
      ok: false,
      kind: 'usage_limit',
      message: 'Claude usage limit reached',
      resetsAt: 1798804800,
    });
    expect(f.calls.filter((c) => c.args[0] !== 'auth')).toHaveLength(1);
  });
});

describe('interpretOutput', () => {
  it('never returns the CLI cost estimate', () => {
    const out = interpretOutput(
      done({ stdout: envelope({ result: 'hi', total_cost_usd: 0.42 }) }),
    );
    expect(JSON.stringify(out)).not.toMatch(/0\.42|cost/);
  });
  it('maps timeout, failure and an empty result', () => {
    expect(interpretOutput(done({ timedOut: true }))).toMatchObject({
      kind: 'timeout',
    });
    expect(interpretOutput(done({ code: 1, stdout: 'garbage' }))).toMatchObject(
      { kind: 'failed' },
    );
    expect(
      interpretOutput(done({ stdout: envelope({ is_error: false }) })),
    ).toMatchObject({ kind: 'failed' });
  });
  it('reads a reset time only in the CLI form', () => {
    expect(parseResetsAt('limit|1798804800')).toBe(1798804800);
    expect(parseResetsAt('limit at 12:00')).toBeUndefined();
  });
});

describe('readAuthStatus', () => {
  it('reads loggedIn and authMethod, and treats unreadable output as logged out', async () => {
    const f = fake(subscription, done());
    expect(
      await readAuthStatus({
        bin: 'claude',
        parentEnv,
        timeoutMs: 1,
        spawn: f.spawn,
      }),
    ).toEqual({
      loggedIn: true,
      authMethod: 'claude.ai',
    });
    const g = fake('', done());
    expect(
      await readAuthStatus({
        bin: 'claude',
        parentEnv,
        timeoutMs: 1,
        spawn: g.spawn,
      }),
    ).toEqual({
      loggedIn: false,
      authMethod: null,
    });
  });
});
