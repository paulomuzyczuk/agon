// How the `claude` child is launched (MZY-668). Everything that decides what the
// child can do or who pays for it is here, pure and unit-tested, so a flag cannot
// be dropped or an environment variable leak by accident.

/**
 * The child's whole environment. An allow-list, never the service's own: with
 * ANTHROPIC_API_KEY (or an auth-token variable) present `claude -p` bills the API
 * instead of the subscription login, and CLAUDE_CODE_USE_* switches providers.
 * HOME is kept because the subscription login lives under it.
 */
export const CHILD_ENV_ALLOW: readonly string[] = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
];

export function buildChildEnv(
  parent: Record<string, string | undefined>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const k of CHILD_ENV_ALLOW) {
    const v = parent[k];
    if (v) env[k] = v;
  }
  return env;
}

/** Credential-bearing variables a service environment may carry that the child never sees. */
export const FORBIDDEN_PARENT_ENV =
  /^(ANTHROPIC_|CLAUDE_CODE_USE_|CLAUDE_CODE_OAUTH_TOKEN|AGON_LLM_API_KEY)/;

export function forbiddenEnvKeys(
  parent: Record<string, string | undefined>,
): string[] {
  return Object.keys(parent).filter(
    (k) => FORBIDDEN_PARENT_ENV.test(k) && parent[k],
  );
}

/**
 * The lockdown, flag by flag (names checked against `claude --help`, v2.1.352):
 *  --tools ""               no built-in tool at all (no Bash, no file read or write)
 *  --strict-mcp-config      MCP servers only from --mcp-config; we pass none
 *  --disable-slash-commands no skills or commands
 *  --safe-mode              CLAUDE.md, memory-style customisations, plugins, hooks,
 *                           agents all off; auth and model selection still work
 *  --setting-sources ""     no user, project or local settings file is read
 *  --no-session-persistence nothing is written to disk
 *  --system-prompt          ours replaces the default prompt entirely
 * Never: --bare (moves Anthropic auth to ANTHROPIC_API_KEY only, i.e. API billing),
 * --dangerously-skip-permissions (with no tools there is nothing to permit),
 * --mcp-config, --settings, --add-dir, --allowedTools.
 * The user turn goes on stdin, not argv, so no prompt text can ever parse as a flag.
 */
export function buildClaudeArgs(opts: {
  model: string;
  system: string;
}): string[] {
  return [
    '-p',
    '--output-format',
    'json',
    '--tools',
    '',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--safe-mode',
    '--setting-sources',
    '',
    '--no-session-persistence',
    '--model',
    opts.model,
    '--system-prompt',
    opts.system,
  ];
}

/** Flags that must never appear, asserted by the unit test and by the runner as a last guard. */
export const FORBIDDEN_FLAGS = [
  '--bare',
  '--dangerously-skip-permissions',
  '--allow-dangerously-skip-permissions',
  '--mcp-config',
  '--settings',
  '--add-dir',
  '--allowedTools',
  '--allowed-tools',
  '--permission-mode',
] as const;

export function assertLockedDown(args: readonly string[]): void {
  const bad = args.filter((a) =>
    (FORBIDDEN_FLAGS as readonly string[]).includes(a),
  );
  const i = args.indexOf('--tools');
  if (bad.length > 0 || i < 0 || args[i + 1] !== '')
    throw new Error(
      `claude host: refusing to run an unlocked child (forbidden: ${bad.join(' ') || 'none'}; --tools "" ${i < 0 ? 'missing' : 'present'})`,
    );
  for (const must of [
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--safe-mode',
    '--no-session-persistence',
  ])
    if (!args.includes(must))
      throw new Error(`claude host: refusing to run without ${must}`);
}
