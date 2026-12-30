# Coach (Leonidas)

A chat in the app (bottom menu, **Coach**) that answers sports-science questions
from your private vault and names the books and papers it used (authors, year, title, pages), can see your plan, recovery and
open illness or injury, sees your nutrition when you ask about food, and can suggest a
change to your training plan, a nutrition goal or a usual meal. It writes nothing by
itself: a suggestion is a card, and only your tap on **Apply** changes anything.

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
up to 8 short excerpts (220 characters each) of vault pages (each given a short id such as E1; the page name is not sent), and a summary of your
data, at most 2,400 characters (3,600 for a question about food), rebuilt for every question:

- your planned sessions for the next 14 days (day, kind, title, distance target);
- the open illnesses and injuries: kind or body part, status, severity, onset date;
- the readiness score (v0, provisional) with its inputs, and the last three nights of
  sleep in minutes;
- your 28-day run, ride and lift totals.

Not sent, by construction: illness and injury notes and symptoms, session detail
lines, lab results, anything from Telegram, and (outside a question about food) meals
and weight. A local model
(Ollama) gets the same summary and it stays on the machine. Vault text is
copyrighted: check the terms of the provider you pick.

For a question about food (eat, meal, kcal, protein, creatine, water, weight, ...) the
summary also holds, in place of the recovery and 28-day totals: your nutrition goals
(key, value, unit), your usual meals, the food catalog names, the last 7 days of logged
intake and your last four weigh-ins. Not sent: goal and meal notes, and your health
records (allergies, conditions, medications), which the app checks itself.

The chat tells you before you choose a remote model that this summary goes with it.
The input is kept near 7,000 characters so a local model keeps the start of its prompt
(Ollama's default window is 4,096 tokens); raise `num_ctx` before raising that.

## Proposed changes to the plan

When you ask for a change, or your data and a source clearly call for one,
Leonidas can attach one proposal to his answer: move a session to a day in the next 14
days, lower its distance, add a note, or rest it. A rest moves the session off its day
onto a later day in that window and records it in a note the app writes (never the
model); the plan and Calendar show the session on the new day, with the note, after the
next sync. It is applied, replay-safe and stale-checked like the others. The card shows what changes (before and
after), why, and the book or paper behind it.

- **Apply** writes it as a hand edit through the plan-adjustment path
  (`session_adjustments`, as `pnpm session:adjust` does); the calendar follows on the
  next `pnpm gcal:sync`. Applying twice, or two taps at once, writes once. If you
  edited the session in the meantime the card goes stale and nothing is written. A note
  is added after your own note, not over it.
- **Not now** discards it and writes nothing.
- A proposal is dropped, with the reason shown under the answer, when it names a
  session he was not shown, raises a distance, leaves the 14-day window, names no source
  that was used, or uses a number that is in neither your data nor the sources.
- With an illness or injury open, a proposal that does not lower the load carries a
  note saying it conflicts with it and suggesting a professional. That note is written
  by the app from your data, not by the model.
- Whichever model wrote the proposal, local or remote, the same tap is needed.

## Answers

- From curated vault pages (`wiki/`) only. With no matching excerpt the reply says it
  cannot find a reliable source and **no model is called** (outcome `vault_empty`).
- **Sources are works, not pages.** `lib/coachSources.ts` reads the inline citations
  `([Authors Year](path/work.pdf#page=N), pp. X-Y)` of each excerpt, plus the book
  metadata pages in `wiki/entities/books/` (title; the PDF file name is the key of the
  work), on the server. An excerpt whose line carries no citation, and is not on a
  book's own page, has **no recorded source and is dropped**: it is never sent and
  cannot be evidence. The model cites an excerpt by its id (`E1`...), never by a
  bibliographic detail; the server maps the id to the work, an invented id is dropped,
  and one work is shown once with all its pages ("Haff & Triplett (2027), NSCA
  Essentials..., pp. 580-585"). Rows written before this change kept wiki page names:
  they are not shown.
- A cited excerpt id must be one that was sent to the model; others are dropped.
- A number must appear in the sent excerpts, in your data summary or in what you wrote,
  else the answer is withheld with the numbers named. Dates do not count as sources
  for numbers.
- No diagnosis: for pain, illness or injury the persona prompt
  (`services/llm/prompts/leonidas.ts`, versioned) says to see a professional.

## Storage

`coach_threads` / `coach_messages` / `coach_proposals`: server-only (not synced to the
phone) and not readable by `mcp_reader`, `dbt_writer` or `lightdash_reader`. Delete a thread from
the Threads list to remove it for good. The question and answer text are never logged.

## Proposed changes to your diet

On a question about food Leonidas can propose one of two changes, as a card with the
before and after, the reason and the vault page behind it:

- **A nutrition goal**: one of the goals he was shown, by at most 20 percent in one
  proposal, to a number that is in your data or a source. A minimum never ends
  above its maximum. Apply sets the goal; it is marked as changed by the coach, so
  `pnpm seed:nutrition-goals` keeps it and says which goals it kept (set `source` back to
  `'seed'` on that row to take the file's value again).
- **A usual meal**: swap a food for another, or add one, in a meal of one of your meal
  templates. The food must be in the food catalog by its exact name. Apply changes the
  template and marks it, so `pnpm seed:meals` keeps it (set `coach_edited_at` to NULL to
  re-seed it).

The same rules as plan proposals: Not now writes nothing, Apply twice writes once, and
a card goes stale, writing nothing, if the goal or meal changed in the meantime.

Health records: a proposal that names an allergy, condition or medication on record, or
that changes a supplement target while a medication or condition is on record, carries a
note (written by the app) to check with a professional. A proposal that would **add** a
food named like an allergy is refused. This is a log and a coach, not medical advice.

**What Apply does not do:** the Agon Meals calendar is not changed. Its standing meal
events come from `scripts/mealCalendarSlots.ts`, not from your meal templates, so a meal
change updates what Agon shows and logs from the template, not those calendar events.
