---
paths:
  - 'lib/coach.ts'
  - 'lib/coachModels.ts'
  - 'services/coach*.ts'
  - 'services/llm/prompts/leonidas.ts'
  - 'app/api/coach/**'
  - 'app/coach/**'
  - 'components/coach/**'
  - 'migrations/20261228090000_coach_threads.sql'
  - 'migrations/20261228100000_coach_proposals.sql'
  - 'lib/coachContext.ts'
  - 'lib/coachProposal.ts'
  - 'lib/coachDiet.ts'
  - 'lib/coachNutrients.ts'
  - 'services/coachDiet.ts'
  - 'migrations/20261228110000_coach_diet_markers.sql'
  - 'lib/coachRace.ts'
  - 'services/claudeHost/**'
  - 'services/llm/adapters/claudeCliCompletion.ts'
  - 'services/coachUsage.ts'
  - 'lib/coachUsage.ts'
  - 'migrations/20261231090000_coach_usage.sql'
  - 'scripts/claude-host.ts'
  - 'deploy/user/agon-claude-host.service'
---

# Coach (Leonidas) — MZY-657 / MZY-661 / MZY-663 / MZY-662

Read `docs/self-hosting/coach.md` for the behaviour. The rules that must survive
a refactor (each has a test in `__tests__/integration/coach.test.ts` or `coachProposals.test.ts`):

- **Claude models run on the subscription, only through the host service (MZY-668).**
  `claude-cli` is an HTTP client (`services/llm/adapters/claudeCliCompletion.ts`); the app
  never spawns `claude` and holds no Claude credential. The host service
  (`services/claudeHost/`, `docs/self-hosting/coach.md`) runs `claude -p` with `--tools ""`,
  `--strict-mcp-config`, `--disable-slash-commands`, `--safe-mode`, `--setting-sources ""`,
  `--no-session-persistence`, an empty temp cwd, the user turn on stdin, and a child
  environment that is an allow-list (no `ANTHROPIC_*`, no `AGON_LLM_API_KEY`). Never add
  `--bare` (moves to API billing), `--dangerously-skip-permissions`, `--mcp-config`,
  `--settings`, `--add-dir`, or a field to the request schema that widens any of this;
  `__tests__/claudeHost/` pins each. A Claude model is listed only for `authMethod:
claude.ai` and the service re-checks at send time. The usage limit is surfaced, never
  retried or rerouted; the CLI cost estimate never leaves the service. The metered
  `anthropic` provider is not a Coach provider (`KNOWN_PROVIDERS`). Single owner, single
  login: nothing may serve other people from this login.
- **Token usage is logged, never shown in Agon (MZY-764).** The host service returns the CLI's
  token counts as `usage` (four non-negative integers, strict schema: `tokenUsageSchema` in
  `services/claudeHost/protocol.ts`) and re-parses every reply through the wire schema, so
  nothing else leaves it; the cost field stays dropped. `services/coachUsage.ts` writes one
  numbers-only row per model call to `coach_usage` (model id, remote flag, outcome, counts,
  duration; NULL = not reported, never 0). Never put question, excerpt or answer text, or a
  money figure, in that table or in the reply. Agon has no view of it: a separate app (seshat)
  will read it. A failed usage write is logged, not fatal. Tests: `__tests__/claudeHost/`,
  `__tests__/integration/coach.test.ts` ("token usage log").
- **One model per answer, named by the client.** `askLeonidas` calls exactly the
  model in the request. No catch-and-retry on another model, no server-side pick,
  no scheduled caller. Remote = any provider except `ollama` (`lib/coachModels.ts`).
- **The reply row is written before the call** (`pending`), so a remote attempt is
  counted and capped even if it never returns.
- **No sourced excerpt, no model call** (`vault_empty`). An excerpt counts only if its
  underlying work is recorded (MZY-667); one with no recorded source (no inline citation,
  not a book metadata page) is dropped before the model sees it.
- **Excerpt retrieval is ranked, not first-N** (`services/vaultExcerpts.ts`): every curated
  page is scanned once per question; lines score by the rarity-weighted count of distinct
  terms, topics over digests; in strict mode unsourced lines are dropped before any cap;
  max 8 lines, 2 per page, deterministic order. Never go back to "first N matches per term".
- **Sources are works, and the model never writes one** (`lib/coachSources.ts`). Excerpts
  are sent as `[E1]`, `[E2]`...; the model cites ids, the server maps them to
  authors/year/title/pages parsed from the page's own citations, an invented id is dropped,
  one work is shown once. The page name is never sent or shown.
- **No internal names in what a user reads**: no "vault" or "sports-science" in any
  user-facing string or in the prompt (`__tests__/lib/coachCopy.test.ts` and the component
  test). `AGON_VAULT_PATH`, `vault_empty` and file names are internal and may stay.
- **What goes to a model** is the typed question, the thread, source excerpts and the
  bounded data blocks of `lib/coachContext.ts` (plan titles and targets, load totals,
  readiness inputs, sleep minutes, kind/status/severity/onset of open illness and
  injury). Structured fields only: no illness or injury notes, symptoms, session
  detail lines or labs; the shapes have no field for them. Diet data is added only
  for a question about food (below). Adding any new source crosses the trust
  boundary again: redo the four threat-model answers for the remote case, and keep
  it free of free text.
- **A proposal changes nothing.** The model names a session by ref (S1, S2, ...) from
  the plan block, never a row id. `validatePlanProposal` (lib/coachProposal.ts) drops
  it unless: the ref was shown, a move is within today..+14 days, a distance is only
  lowered, an excerpt that was sent (with a recorded source) is cited, and every number is in the
  data, the excerpts or the question. A rest proposal (MZY-665) moves the session off its day onto a
  later day in the same window (a date is required; no new outcome value, no distance
  change) and its note is `restNote`, written by the server: the model's note is dropped.
  It keeps the illness conflict note, since the session still happens later. The conflict note for an open illness or injury is written by
  the server, never the model. The only write is `POST /api/coach/proposals/:id`
  `apply`, through `upsertAdjustment` (session_adjustments), replay-safe (claim the
  row `pending -> applied` first), stale-checked against the session as it was.
- **Diet data goes to a model only for a question about food** (`wantsDiet`): goals
  (key, value, unit), usual meals with refs and the nutrients of each item for its
  quantity, the food catalog with per-serving nutrients (MZY-762), 7 days of logged intake,
  the last 4 weigh-ins. Never goal or meal notes, and never the health records
  (allergies, conditions, medications): those are matched on the server
  (`healthNote`), which adds the card's note and refuses to ADD a food named like an
  allergy. A diet proposal made on a question that was not about food is dropped.
- **Nutrient values are the catalog's, computed by the server (MZY-762).** The catalog block
  is `name | serving | kcal | protein g | carbs g | fat g` per serving (one decimal), the
  usual-meals block adds each item's totals for its quantity (`lib/coachNutrients.ts`).
  The catalog has its own room (`CATALOG_BLOCK_CHARS`, whole rows only); over it the
  lowest-ranked foods are left out: first foods in a usual meal of the question's slot,
  then foods in any usual meal, then the rest, each by name, and the block says foods were left out.
  A food that was not shown is refused. A swap or add proposal carries `nutrients` computed by the
  server from the catalog and the quantity; a nutrient figure in the model's reason ("12 g
  protein", "kcal 300") must equal one of those (per serving, total, or the difference),
  within 0.55, or the proposal is dropped, even when the number is elsewhere in the data.
  Never take a nutrient figure from the model. No new field reaches the model beyond the foods
  table's serving and macro columns; food and meal notes stay out.
- **Diet proposals have size rails, not targets**: a goal moves by at most
  `GOAL_STEP_MAX` (20 percent) per proposal, a `_min`/`_max` pair never crosses, a food
  must be an exact catalog name, and every number must be in the data or a sent page.
  Apply is claim-first and stale-checked like the plan one (`StaleProposal`).
- **A re-seed must not undo an applied change.** `nutrition_goals.source = 'coach'` and
  `meal_templates.coach_edited_at` mark what the coach changed; `upsertNutritionGoal` and
  `upsertMealTemplate` skip those rows (and the seed scripts say so). Anything new that
  overwrites seeded data needs the same guard.
- **The Meals calendar follows the `cut_day` templates, but only through `pnpm gcal:sync-meals`.**
  Apply changes the template, not Calendar; the card says so. Do not claim Apply updates Calendar.
- **The prompt must fit Ollama's 4096-token window.** The persona prompt is ~2.8k chars
  and the input is capped at `COACH_PROMPT_BUDGET_CHARS` (7000); the data (5,200 characters
  for a question about food, 2,400 otherwise) yields to the excerpts (`NOTES_MIN_CHARS`). Raise `num_ctx` before raising a cap; a prompt over
  the window silently loses its START (the persona and the rules).
- **ISO dates never vouch for numbers** (`unsupportedNumbers` sets them aside on both
  sides): otherwise the "12" in 2026-12-28 would make any 12 in an answer "sourced".
- Settings go only to their own provider (`completionConfigFor`): the Ollama URL
  must never reach the Claude host adapter, and no API key reaches a Coach provider.
- Threads are server-only and revoked from the read-only roles; keep new coach
  tables out of MCP/dbt reach the same way.
- **Goal races (MZY-670).** The race block (`lib/coachRace.ts`) is structured fields only:
  clipped name, date, start and zone, distance, priority, phase, days to go. No goal time,
  no location. A proposal naming a race session is refused by the server, and a move into a
  race's final week gets a server-written note (`raceWeekNote`), never model text.
