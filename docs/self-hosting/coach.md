# Coach (Leonidas)

A chat in the app (bottom menu, **Coach**) that answers sports-science questions
from your private vault, cites the pages it used, can see your plan, recovery and
open illness or injury, and can suggest a change to your training plan. It writes
nothing by itself: a suggestion is a card, and only your tap on **Apply** changes the
plan. It cannot see your diet yet.

## Models: chosen per answer

`AGON_COACH_MODELS` lists what the picker offers, as `provider/model` separated by
semicolons (`ollama`, `claude-cli`, `anthropic`; adapters live in `services/llm/`).
Unset, the list is the single model of `AGON_LLM_PROVIDER` / `AGON_LLM_MODEL`.

- **Local** (`ollama`): the default. The first available local model is selected
  for every new question.
- **Remote** (`claude-cli`, `anthropic`): marked before you choose. A remote model
  runs only when you pick it for that answer, and the choice resets to the local
  default after the send. It is never a fallback when the local model fails and
  never runs from a scheduled job.
- A model that cannot answer (Ollama unreachable, model not pulled, no
  `AGON_LLM_API_KEY`, `claude` not installed) is listed disabled with the reason.
- `AGON_COACH_REMOTE_MAX_PER_MONTH` (optional) stops remote answers at that count
  per calendar month (UTC). The picker shows the month's count either way. Attempts
  count even when the model did not answer, because the call may still have cost
  money. Only a count is kept: the adapters do not report tokens.

## What leaves the machine with a remote model

The question you typed, up to the last 6 turns of the thread (300 characters each),
up to 8 short excerpts (220 characters each) of vault pages, and a summary of your
data, at most 3,200 characters, rebuilt for every question:

- your planned sessions for the next 14 days (day, kind, title, distance target);
- the open illnesses and injuries: kind or body part, status, severity, onset date;
- the readiness score (v0, provisional) with its inputs, and the last three nights of
  sleep in minutes;
- your 28-day run, ride and lift totals.

Not sent, by construction: illness and injury notes and symptoms, session detail
lines, lab results, meals, body measurements, anything from Telegram. A local model
(Ollama) gets the same summary and it stays on the machine. Vault text is
copyrighted: check the terms of the provider you pick.

The chat tells you before you choose a remote model that this summary goes with it.

## Proposed changes to the plan

When you ask for a change, or your data and a vault page clearly call for one,
Leonidas can attach one proposal to his answer: move a session to a day in the next 14
days, lower its distance, or add a note. The card shows what changes (before and
after), why, and the vault page behind it.

- **Apply** writes it as a hand edit through the plan-adjustment path
  (`session_adjustments`, as `pnpm session:adjust` does); the calendar follows on the
  next `pnpm gcal:sync`. Applying twice, or two taps at once, writes once. If you
  edited the session in the meantime the card goes stale and nothing is written. A note
  is added after your own note, not over it.
- **Not now** discards it and writes nothing.
- A proposal is dropped, with the reason shown under the answer, when it names a
  session he was not shown, raises a distance, leaves the 14-day window, cites no page
  that was sent, or uses a number that is in neither your data nor the vault pages.
- With an illness or injury open, a proposal that does not lower the load carries a
  note saying it conflicts with it and suggesting a professional. That note is written
  by the app from your data, not by the model.
- Whichever model wrote the proposal, local or remote, the same tap is needed.

## Answers

- From curated vault pages (`wiki/`) only. With no matching page the reply says the
  vault has nothing and **no model is called**.
- A cited page must be one that was sent to the model; others are dropped.
- A number must appear in the sent pages, in your data summary or in what you wrote,
  else the answer is withheld with the numbers named. Dates do not count as sources
  for numbers.
- No diagnosis: for pain, illness or injury the persona prompt
  (`services/llm/prompts/leonidas.ts`, versioned) says to see a professional.

## Storage

`coach_threads` / `coach_messages` / `coach_proposals`: server-only (not synced to the
phone) and not readable by `mcp_reader`, `dbt_writer` or `lightdash_reader`. Delete a thread from
the Threads list to remove it for good. The question and answer text are never logged.
