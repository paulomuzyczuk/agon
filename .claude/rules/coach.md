---
paths:
  - "lib/coach.ts"
  - "lib/coachModels.ts"
  - "services/coach*.ts"
  - "services/llm/prompts/leonidas.ts"
  - "app/api/coach/**"
  - "app/coach/**"
  - "components/coach/**"
  - "migrations/20261228090000_coach_threads.sql"
  - "migrations/20261228100000_coach_proposals.sql"
  - "lib/coachContext.ts"
  - "lib/coachProposal.ts"
---

# Coach (Leonidas) — MZY-657 / MZY-661 / MZY-663

Read `docs/self-hosting/coach.md` for the behaviour. The rules that must survive
a refactor (each has a test in `__tests__/integration/coach.test.ts` or `coachProposals.test.ts`):

- **One model per answer, named by the client.** `askLeonidas` calls exactly the
  model in the request. No catch-and-retry on another model, no server-side pick,
  no scheduled caller. Remote = any provider except `ollama` (`lib/coachModels.ts`).
- **The reply row is written before the call** (`pending`), so a remote attempt is
  counted and capped even if it never returns.
- **No vault page, no model call** (`vault_empty`).
- **What goes to a model** is the typed question, the thread, vault excerpts and the
  bounded data blocks of `lib/coachContext.ts` (plan titles and targets, load totals,
  readiness inputs, sleep minutes, kind/status/severity/onset of open illness and
  injury). Structured fields only: no illness or injury notes, symptoms, session
  detail lines, labs, meals or body measurements; the shapes have no field for them.
  Adding any new source (diet, MZY-662) crosses the trust boundary again: redo the
  four threat-model answers for the remote case, and keep it free of free text.
- **A proposal changes nothing.** The model names a session by ref (S1, S2, ...) from
  the plan block, never a row id. `validatePlanProposal` (lib/coachProposal.ts) drops
  it unless: the ref was shown, a move is within today..+14 days, a distance is only
  lowered, a vault page that was sent is cited, and every number is in the data, the
  pages or the question. The conflict note for an open illness or injury is written by
  the server, never the model. The only write is `POST /api/coach/proposals/:id`
  `apply`, through `upsertAdjustment` (session_adjustments), replay-safe (claim the
  row `pending -> applied` first), stale-checked against the session as it was.
- **ISO dates never vouch for numbers** (`unsupportedNumbers` sets them aside on both
  sides): otherwise the "12" in 2026-12-28 would make any 12 in an answer "sourced".
- Credentials go only to their own provider (`completionConfigFor`): the Ollama URL
  must never reach the hosted adapter.
- Threads are server-only and revoked from the read-only roles; keep new coach
  tables out of MCP/dbt reach the same way.
