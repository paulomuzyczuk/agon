# Security notes

Trust boundaries that need more than a code comment. Each entry answers the four
threat-modelling questions (`.claude/rules/engineering.md`). Secrets, tokens and
personal data never go in this file.

## Claude models in the Coach: a host service and a remote LLM (MZY-668)

**What are we building?** A Coach answer can run on the owner's Claude subscription.
A small service on the host (`services/claudeHost/`, `pnpm claude-host`, a systemd user
unit) runs `claude -p`; the app container calls it over the Docker bridge with a shared
secret. Two boundaries are new: the app-to-host process boundary, and text leaving the
machine to Anthropic when a Claude model is picked (question, last 6 turns, up to 8
short vault excerpts, and the bounded data summary of `lib/coachContext.ts`:
structured fields only, no notes).

**What can go wrong?**

- Prompt injection: an excerpt, a thread turn or a data field tells the model to run a
  command, read a file or call a connector. The CLI could do that if it had tools.
- The app (or anything on the bridge network) abuses the service: a request that
  widens the child (flags, tools, MCP, cwd), or an unauthenticated caller.
- The subscription login leaks (container compromise, logs, environment).
- The call bills the API instead of the subscription (an `ANTHROPIC_API_KEY` in the
  environment wins over the login), or a signed-out login silently changes method.
- Personal context leaks: the owner's CLAUDE.md, memory, plugins or connectors reach the
  model or Anthropic.
- The service is used for someone other than the owner (outside Anthropic's terms for a
  personal subscription) or reached from the LAN.
- Usage-limit errors trigger retries or a fallback to another model or the API.
- Health-adjacent text lands in service logs.
- Denial of service: oversize bodies, many concurrent calls, a hung child.

**What will we do about it?**

- No tools exist for the child: `--tools ""`, `--strict-mcp-config` with no config,
  `--disable-slash-commands`, `--safe-mode`, `--setting-sources ""`,
  `--no-session-persistence`, empty temp cwd per call (deleted afterwards), prompt on
  stdin, no `--bare`, no permission skip. Injection can change the text of an answer
  only; the existing server-side checks (cited source was sent, numbers sourced, a
  proposal changes nothing until Apply) still stand.
- The request schema is strict (model alias pattern that cannot start with `-`, system
  and user text only, size caps, unknown fields rejected); bearer secret of at least 32
  characters compared in constant time; auth is checked before routing; 413/415/400
  before any process starts; at most 2 concurrent calls; a hard child timeout.
- The login stays on the host under the owner's home. The app holds only the shared
  secret (a different, revocable credential). The service has its own env file, not
  `.env.local`. Bind is the Docker bridge gateway address or loopback; a wildcard bind
  is refused at startup.
- The child environment is an allow-list (`PATH`, `HOME`, locale). A Claude model is
  listed only for `authMethod: claude.ai` and the service re-checks before each call.
- The metered `anthropic` provider is removed from the Coach picker; no fallback code
  path exists; a usage limit is returned to the user once and not retried; the CLI's
  cost estimate is dropped at the service.
- Docs state the single-owner rule; the remote label and monthly count/cap stay in the
  picker. Logs carry sizes, model alias, outcome and timing only.

**Did we do a good job?** Verified with real calls (see the PR): no owner memory in the
model's context, a deliberately set dummy `ANTHROPIC_API_KEY` ignored, an injection
excerpt with no effect, a signed-out login refused without starting the model. Tests pin
the argument list, the environment, the schema and the auth. Residual risks: the model
can still write misleading text (mitigated by the sourced-number and cited-source checks,
not eliminated); anything on the Docker bridge that learns the secret can ask the service
for completions on the owner's usage; Anthropic receives the excerpts and the data summary
for that answer; the secret is plain text in two files (mode 600 for the service's).
Revisit if the service ever gets a second user or a non-loopback listener beyond the bridge.
