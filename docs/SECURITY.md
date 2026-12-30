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

## Nutrient values in the Coach's food context (MZY-762)

**What are we building?** For a question about food, the data summary sent to the model (local or,
when a Claude model is picked, Anthropic) gains the foods table's serving and per-serving
calories, protein, carbs and fat for each catalog food, and the same figures for each item of the
owner's usual meals at its quantity. The server computes every figure shown or stored; a meal
proposal stores them and checks the figures the model quotes.

**What can go wrong?**

- More personal diet data leaves the machine for a remote model (the usual-meal totals).
- A model states a nutrient figure that is wrong or invented, and the owner acts on it.
- A figure that is present elsewhere in the data (intake, another food) is borrowed to make
  a swap look matched, passing the "number is in the data" guard.
- A larger summary pushes the persona out of a local model's window, or crowds out the
  sourced excerpts.
- A catalog food the model never saw (cut for room) is named from memory, with figures nobody checked.
- Free text rides along (food notes, long serving units).

**What will we do about it?**

- Only structured columns are sent: serving quantity, serving unit (clipped to 20 characters),
  and four numbers. Food and meal notes, health records and goal notes stay out. The meal totals
  are derivable from the intake summary already sent for food questions, so no new class of
  data is disclosed.
- Figures are rounded to one decimal and computed by the server (`lib/coachNutrients.ts`). A
  nutrient figure in a proposal's reason must match the catalog value, the total for the
  quantity or the difference between the two foods, within 0.55; otherwise the proposal is
  dropped with the reason. Numbers the server computed count as "in the data" for the existing
  number guard; nothing else does.
- A proposal may name only a food whose row was in what was sent (checked against the sent
  text), in addition to the exact-name, allergy and quantity checks. Nothing changes until Apply;
  Apply stays claim-first and stale-checked.
- The catalog has its own room (1,800 characters, whole rows only), the data total for a food
  question is 5,200, the prompt input stays at 7,000 and the excerpts keep their 800
  characters minimum. Low-ranked foods are dropped first and the block says foods were left out.
- Remote warning: unchanged. It names the plan, recovery, load and illness or injury summary and
  predates diet data (MZY-662); this change adds values to blocks that were already sent and
  does not change what the warning is true about. It still does not mention nutrition data
  for food questions; flagged for the owner.

**Did we do a good job?** Unit tests pin the row format, the room, the drop order, the
rounding, the rejection of a quoted figure that is not the catalog's (including one that is in
the data elsewhere) and of a food that was not shown; integration tests show the model the
figures and keep the proposal pending, unchanged until Apply, replay-safe. Residual: the
model can still write misleading prose around correct figures, and a remote model receives the
owner's usual-meal quantities and foods (already the case before this change).
