import {
  assertLockedDown,
  buildChildEnv,
  buildClaudeArgs,
  CHILD_ENV_ALLOW,
  forbiddenEnvKeys,
} from '@/services/claudeHost/lockdown';

describe('buildChildEnv', () => {
  const parent = {
    PATH: '/usr/bin',
    HOME: '/home/zz',
    LANG: 'C.UTF-8',
    ANTHROPIC_API_KEY: 'zz-key',
    ANTHROPIC_AUTH_TOKEN: 'zz-token',
    ANTHROPIC_BASE_URL: 'http://zz',
    AGON_LLM_API_KEY: 'zz-llm',
    AGON_CLAUDE_HOST_SECRET: 'zz-secret',
    CLAUDE_CODE_USE_BEDROCK: '1',
    CLAUDE_CODE_OAUTH_TOKEN: 'zz-oauth',
    DATABASE_URL: 'postgres://zz',
  };
  it('carries only the allow-list: no ANTHROPIC_*, no AGON_LLM_API_KEY, nothing else', () => {
    const env = buildChildEnv(parent);
    expect(Object.keys(env).sort()).toEqual(['HOME', 'LANG', 'PATH']);
    for (const k of Object.keys(env)) expect(CHILD_ENV_ALLOW).toContain(k);
    expect(JSON.stringify(env)).not.toMatch(/zz-key|zz-token|zz-llm|zz-oauth/);
  });
  it('names the credential variables a service environment must not hand on', () => {
    expect(forbiddenEnvKeys(parent).sort()).toEqual([
      'AGON_LLM_API_KEY',
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'ANTHROPIC_BASE_URL',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'CLAUDE_CODE_USE_BEDROCK',
    ]);
  });
});

describe('buildClaudeArgs', () => {
  const args = buildClaudeArgs({ model: 'haiku', system: 'zz system' });
  it('has no tools, no MCP, no commands, no settings, no persistence', () => {
    const i = args.indexOf('--tools');
    expect(args[i + 1]).toBe('');
    expect(args).toEqual(
      expect.arrayContaining([
        '--strict-mcp-config',
        '--disable-slash-commands',
        '--safe-mode',
        '--no-session-persistence',
      ]),
    );
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
  });
  it('never includes --bare, a permission skip, an MCP config or extra dirs', () => {
    for (const bad of [
      '--bare',
      '--dangerously-skip-permissions',
      '--mcp-config',
      '--settings',
      '--add-dir',
      '--allowedTools',
    ])
      expect(args).not.toContain(bad);
  });
  it('keeps the user turn out of argv: it goes on stdin', () => {
    const a = buildClaudeArgs({ model: 'haiku', system: 's' });
    expect(a.at(-2)).toBe('--system-prompt');
    expect(a.at(-1)).toBe('s');
  });
  it('is accepted by the guard, and the guard rejects an unlocked list', () => {
    expect(() => assertLockedDown(args)).not.toThrow();
    expect(() => assertLockedDown(['-p', '--bare'])).toThrow(/unlocked/);
    expect(() =>
      assertLockedDown([...args, '--dangerously-skip-permissions']),
    ).toThrow(/unlocked/);
    expect(() =>
      assertLockedDown(args.filter((a) => a !== '--strict-mcp-config')),
    ).toThrow(/strict-mcp-config/);
    expect(() =>
      assertLockedDown(['-p', '--tools', 'Bash', '--safe-mode']),
    ).toThrow(/unlocked/);
  });
});
