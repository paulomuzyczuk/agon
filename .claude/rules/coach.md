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
---

# Coach (Leonidas) — MZY-657 / MZY-661

Read `docs/self-hosting/coach.md` for the behaviour. The rules that must survive
a refactor (each has a test in `__tests__/integration/coach.test.ts`):

- **One model per answer, named by the client.** `askLeonidas` calls exactly the
  model in the request. No catch-and-retry on another model, no server-side pick,
  no scheduled caller. Remote = any provider except `ollama` (`lib/coachModels.ts`).
- **The reply row is written before the call** (`pending`), so a remote attempt is
  counted and capped even if it never returns.
- **No vault page, no model call** (`vault_empty`).
- **Only typed questions, the thread and vault excerpts go to a model.** Adding
  plan/load/recovery/diet context (MZY-663, MZY-662) crosses the trust boundary
  again: redo the four threat-model answers for the remote case.
- Credentials go only to their own provider (`completionConfigFor`): the Ollama URL
  must never reach the hosted adapter.
- Threads are server-only and revoked from the read-only roles; keep new coach
  tables out of MCP/dbt reach the same way.
