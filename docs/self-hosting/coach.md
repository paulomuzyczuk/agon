# Coach (Leonidas)

A chat in the app (bottom menu, **Coach**) that answers sports-science questions
from your private vault, cites the pages it used and never writes anything about
you. In this first piece it cannot see your plan, load, recovery or nutrition.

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

The question you typed, up to the last 6 turns of the thread (300 characters each)
and up to 8 short excerpts (220 characters each) of vault pages. Nothing from the
database. Vault text is copyrighted: check the terms of the provider you pick.

## Answers

- From curated vault pages (`wiki/`) only. With no matching page the reply says the
  vault has nothing and **no model is called**.
- A cited page must be one that was sent to the model; others are dropped.
- A number must appear in the sent pages or in what you wrote, else the answer is
  withheld with the numbers named.
- No diagnosis: for pain, illness or injury the persona prompt
  (`services/llm/prompts/leonidas.ts`, versioned) says to see a professional.

## Storage

`coach_threads` / `coach_messages`: server-only (not synced to the phone) and not
readable by `mcp_reader`, `dbt_writer` or `lightdash_reader`. Delete a thread from
the Threads list to remove it for good. The question and answer text are never logged.
