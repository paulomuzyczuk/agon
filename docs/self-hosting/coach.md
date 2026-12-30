# Coach (Leonidas)

A chat in the app (bottom menu, **Coach**) that answers sports-science questions
from your private vault and names the books and papers it used (authors, year, title, pages), can see your plan, recovery and
open illness or injury, sees your nutrition when you ask about food, and can suggest a
change to your training plan, a nutrition goal or a usual meal. It writes nothing by
itself: a suggestion is a card, and only your tap on **Apply** changes anything.

## Models: chosen per answer

`AGON_COACH_MODELS` lists what the picker offers, as `provider/model` separated by
semicolons (`ollama`, `claude-cli`; adapters live in `services/llm/`). Unset, the list
is the single model of `AGON_LLM_PROVIDER` / `AGON_LLM_MODEL`. The metered
`anthropic` API provider is **not** offered in the Coach: an `anthropic/...` entry is
reported as invalid, so nothing in the picker can bill API credits.

- **Local** (`ollama`): the default. The first available local model is selected
  for every new question.
- **Remote** (`claude-cli`): marked before you choose, and it uses your Claude
  subscription (see below). A remote model runs only when you pick it for that answer,
  and the choice resets to the local default after the send. It is never a fallback
  when the local model fails and never runs from a scheduled job.
- A model that cannot answer (Ollama unreachable, model not pulled, the Claude host
  service down or signed out) is listed disabled with the reason.
- `AGON_COACH_REMOTE_MAX_PER_MONTH` (optional) stops remote answers at that count
  per calendar month (UTC). The picker shows the month's count either way. Attempts
  count even when the model did not answer. Only a count is kept: the adapters do not
  report tokens, and the CLI's cost field is an estimate that is never shown as spend.

## Claude models on your subscription (MZY-668)

`AGON_COACH_MODELS=ollama/qwen2.5:7b;claude-cli/sonnet` adds a Claude model. Names are
the ones Claude Code accepts: an alias (`haiku`, `sonnet`, `opus`) or a pinned id.

**Personal use only.** The service runs `claude -p` under **your own** subscription
login, for **your own** Agon instance. Anthropic's terms allow personal use of your own
subscription from your own tools; they do not allow routing other people's requests
through your login. So: one login, one owner, one instance. Do not expose the service
to other people, do not share the secret, and do not run it for a household or a team.
If you host Agon for someone else, they need their own subscription on their own host,
or the local model.

How it is wired, and why:

- **Where `claude` runs.** Not in the app container. A small service on the host
  (`pnpm claude-host`, `deploy/user/agon-claude-host.service`, a systemd user unit)
  owns the login under your home directory. The app calls it over the Docker host
  bridge gateway address (the one the service binds to; `host.docker.internal` resolves to the default bridge and does not reach it) with a shared secret.
  The app holds no Claude credential: a compromised app container cannot read the login.
- **Setup** (the unit header repeats this): write `~/.config/agon/claude-host.env`
  (mode 600) with `AGON_CLAUDE_HOST_SECRET` (`openssl rand -hex 32`),
  `AGON_CLAUDE_HOST_BIND` and `AGON_CLAUDE_HOST_PORT`; put the same secret and
  `AGON_CLAUDE_HOST_URL=http://<bridge-gateway>:8787` in `.env.local`; run
  `deploy/user/install.sh agon-claude-host`, then enable the unit. It is not in the
  default install set. Bind it to the **Docker bridge gateway address** of the compose
  network (`docker network inspect <project>_default --format '{{(index .IPAM.Config 0).Gateway}}'`):
  a container reaches the host at that address, not at `127.0.0.1`, and that address is
  not on your LAN. A wildcard bind (`0.0.0.0`) is refused at startup. If a host firewall
  (ufw) drops container-to-host traffic, allow the compose subnet to that port only.
- **What the child can do: nothing but answer.** Every call runs `claude -p` with no
  tools (`--tools ""`), no MCP (`--strict-mcp-config`, no config passed), no skills or
  commands, no settings files, no hooks or plugins (`--safe-mode`,
  `--setting-sources ""`), no session saved, in a fresh empty directory that is deleted
  afterwards. It never uses `--bare` (that would move the call to API billing) nor
  `--dangerously-skip-permissions`. Your CLAUDE.md, memory and connectors never reach
  the model, and text inside an excerpt cannot run a command or read a file because no
  tool exists.
- **Billing: subscription, structurally.** The child's environment is an allow-list
  (`PATH`, `HOME`, locale): no `ANTHROPIC_*`, no `AGON_LLM_API_KEY`, so a key set
  anywhere cannot be picked up (Claude Code prefers a key over the login). A Claude model
  is listed only while `claude auth status` reports `claude.ai`, and the service checks
  again before every call: a signed-out or API-key login is refused, never run.
- **Limits.** Subscription usage shares the allowance of your own Claude use. A usage
  limit is shown to you ("Claude usage limit reached until ...") and is not retried, on
  this model or any other. There is no fallback to the API.
- **If the host is down** the Claude entry is disabled with the reason and sending is
  refused. Logs hold sizes and timings, never a question or an answer.

## Token usage log (MZY-764)

Every Coach model call writes one row to `coach_usage`: model, local or remote, outcome,
duration and the token counts the model reported (input, output, cache read, cache creation).
Nothing about the question or the answer is stored there, and there is no money figure: the
Claude CLI's cost is an estimate and is dropped on the host. The counts are Agon's own, not your
plan's meter (it cannot be read). Agon does not display them; read the table directly or from a
separate app. A count the model did not report is empty, not zero.

## What leaves the machine with a remote model

The question you typed, up to the last 6 turns of the thread (300 characters each),
up to 8 short excerpts (220 characters each) of vault pages (each given a short id such as E1; the page name is not sent), and a summary of your
data, at most 2,400 characters (5,200 for a question about food), rebuilt for every question:

- your planned sessions for the next 14 days (day, kind, title, distance target);
- the open illnesses and injuries: kind or body part, status, severity, onset date;
- the readiness score (v0, provisional) with its inputs, and the last three nights of
  sleep in minutes;
- your 28-day run, ride and lift totals.

Not sent, by construction: illness and injury notes and symptoms, session detail
lines, lab results, anything from Telegram, and (outside a question about food) meals
and weight. A local model
(Ollama) gets the same summary and it stays on the machine. Vault text is
copyrighted: Anthropic receives excerpts of it when you pick a Claude model; check its terms.

For a question about food (eat, meal, kcal, protein, creatine, water, weight, ...) the
summary also holds, in place of the recovery and 28-day totals: your nutrition goals
(key, value, unit), your usual meals with the calories, protein, carbs and fat of each item
for its quantity, the food catalog (name, serving, and calories, protein, carbs and fat per
serving; when it is too long for its room, foods you do not use in a usual meal are left out
first, then foods outside the meal the question is about), the last 7 days of logged
intake and your last four weigh-ins. Not sent: goal and meal notes, food notes, and your health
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
  templates. The food must be in the food catalog by its exact name, and any calorie, protein, carb or fat
  figure in the reason must match the catalog (the app computes them; a mismatch drops the suggestion). Apply changes the
  template and marks it, so `pnpm seed:meals` keeps it (set `coach_edited_at` to NULL to
  re-seed it).

The same rules as plan proposals: Not now writes nothing, Apply twice writes once, and
a card goes stale, writing nothing, if the goal or meal changed in the meantime.

Health records: a proposal that names an allergy, condition or medication on record, or
that changes a supplement target while a medication or condition is on record, carries a
note (written by the app) to check with a professional. A proposal that would **add** a
food named like an allergy is refused. This is a log and a coach, not medical advice.

**What Apply does not do:** the Agon Meals calendar is not changed. Its standing meal
events are generated from your `cut_day` meal templates by `pnpm gcal:sync-meals`, so after a
meal change run that command to update them (see `google-calendar.md`).
