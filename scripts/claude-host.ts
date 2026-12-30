import { assertSafeBind } from '../lib/webBind';
import { logger } from '../services/logger';
import { forbiddenEnvKeys } from '../services/claudeHost/lockdown';
import {
  readAuthStatus,
  runCompletion,
  type RunnerConfig,
} from '../services/claudeHost/runClaude';
import { createClaudeHostServer } from '../services/claudeHost/server';

// The Claude host service (MZY-668): `claude -p`, locked down, behind a bearer
// secret, on the machine where the subscription login lives. The app container
// never holds that login. For the owner's own login and instance ONLY: it is not
// a way to serve other people from one subscription (docs/self-hosting/coach.md).
//
//   pnpm claude-host      (the user unit deploy/user/agon-claude-host.service runs this)
//
// It does NOT load the app's .env.local (database password, tokens): the unit
// gives it a small EnvironmentFile with the AGON_CLAUDE_HOST_* keys only. Bind it to the Docker bridge gateway address so the app container can
// reach it and nothing else can; a wildcard bind is refused.

const secret = process.env.AGON_CLAUDE_HOST_SECRET?.trim() ?? '';
const host = process.env.AGON_CLAUDE_HOST_BIND?.trim() || '127.0.0.1';
const port = Number(process.env.AGON_CLAUDE_HOST_PORT) || 8787;

assertSafeBind({
  bindHost: host,
  bindPort: port,
  sessionTtlSeconds: 0,
  allowPublic: false,
});

const forbidden = forbiddenEnvKeys(process.env);
if (forbidden.length > 0)
  logger.warn(
    'claude host: credential variables in the service environment are ignored by the child',
    { keys: forbidden },
  );

const cfg: RunnerConfig = {
  bin: process.env.AGON_CLAUDE_HOST_BIN?.trim() || 'claude',
  parentEnv: process.env,
  timeoutMs: Number(process.env.AGON_CLAUDE_HOST_TIMEOUT_MS) || 120_000,
};

const server = createClaudeHostServer({
  secret,
  status: () => readAuthStatus(cfg),
  complete: (req) => runCompletion(cfg, req),
  log: (msg, ctx) => logger.info(`claude host: ${msg}`, ctx),
});
server.listen(port, host, () =>
  logger.info('claude host listening', { host, port }),
);
