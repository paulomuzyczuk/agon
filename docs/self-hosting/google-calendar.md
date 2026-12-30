# Google Calendar Setup

Pushes your `planned_sessions` (from `lib/training/trainingProgram.ts` — see
[`training-program.md`](training-program.md)) to two dedicated Google
Calendars: "Agon Training" and "Agon Meals", so your
program shows up alongside the rest of your calendar with per-session
detail (sets × reps for lifts, interval structure for quality runs) and,
if you've set up route suggestions, clickable route links on run events.

## 1. Reuse or create an OAuth client

You can reuse the same Google Cloud project + OAuth client from
[`google-health.md`](google-health.md) if you already set that up — just add
one more scope and redirect URI to it. Otherwise, follow that guide's step 1
first, creating a project for this integration alone.

1. **APIs & Services → Library** → enable the **Google Calendar API**.
2. On the OAuth consent screen, add the scope
   `https://www.googleapis.com/auth/calendar`.
3. On the OAuth client, add an Authorized redirect URI matching
   `GOOGLE_CALENDAR_REDIRECT_URI`.
4. Set in `.env.local`:
   ```sh
   GOOGLE_CALENDAR_CLIENT_ID=...
   GOOGLE_CALENDAR_CLIENT_SECRET=...
   GOOGLE_CALENDAR_REDIRECT_URI=http://localhost:3000/google-calendar/callback
   ```
   (You may reuse the Health client id/secret directly if that OAuth client
   also lists this redirect URI + scope.)

## 2. Authorize + sync

```sh
pnpm gcal:auth      # one-time CLI OAuth flow, same "copy the code from the URL" pattern as gh:auth
pnpm gcal:sync       # idempotent — inserts/patches events on gcal_event_id, never duplicates
```

`gcal:sync` is run by hand — re-run it after `pnpm seed:planned` or any
program change to push the delta. The weekly job below keeps the *past* in
line with what you actually did.

### Preview a sync: `--dry-run`

```sh
pnpm gcal:sync --dry-run              # prints what a real run would do; writes nothing
pnpm gcal:sync --dry-run --reconcile  # ...and lists the hand edits it would read back
```

A real run patches every linked event each time (Google's `updated` stamp
moves even when nothing changed), so the only way to check it used to be to
write to your live calendar. The dry run makes no insert, patch or delete and
leaves the link columns alone; it reports how many events it would create,
update and remove. It does not generate route links (that calls the routing
API and stores rows), and a patch that would 404 because you deleted the event
counts as an update; only the real run finds that out. The very first run on a
new account still creates the two empty calendars, since nothing can be
previewed without them.

### Moving a session

Two supported ways, both end in a `gcal:sync`:

- **In Google Calendar.** Drag the event, then run `pnpm gcal:sync --reconcile`.
  Reconcile reads the move back (date and time) before pushing, so the sync
  doesn't undo it. Always use `--reconcile` after editing events by hand.
- **From the command line.**

  ```sh
  pnpm session:adjust 2026-10-29 run --date=2026-10-30 --at=18:30
  pnpm gcal:sync --dry-run   # check, then
  pnpm gcal:sync
  ```

  `--date` moves the day, `--at HH:MM` pins the start time (athlete-local),
  `--km`, `--desc` and `--note` override the rest. Nothing edits the program
  itself, so `pnpm seed:planned` can re-run later without losing the change.

A session is addressed by its **program date** (where the plan put it), which
stops matching once it has been moved, whether here or by dragging it in
Calendar. Pass `--calendar` to address it by the date it sits on now:
`pnpm session:adjust 2026-10-30 run --calendar --at=19:00`.

## Weekly reconciliation with recorded data (MZY-417)

Recorded data is the source of truth for sessions that have already happened;
the calendar follows it. Every Monday 06:00 a timer runs
`pnpm gcal:weekly-reconcile --write`, which looks back 14 days:

1. **Reads your calendar edits back** (a moved or retitled event). Moving an
   event is how you say which day a session happened, so that date is what the
   data is attributed to.
2. **Attributes each run/ride to the session on that calendar date** — never by
   comparing clock times. Two activities on one day go to the sessions by closest
   distance; a commute's two legs by morning / afternoon.
3. **Marks the event.** Done: `✅` in the title, the actual distance, the actual
   start time and duration, and a note with the planned distance and the source.
   Nothing recorded on its day: `❌ Not done` — the event stays, history is not
   deleted. Lifts and sessions from today on are left alone (no lift data yet;
   a session still to do is not a missed one).
4. **Pushes the result** to Google Calendar and sends a one-line summary to
   Telegram.

```sh
pnpm gcal:weekly-reconcile                 # dry run: prints what would change
pnpm gcal:weekly-reconcile --write         # apply, sync, notify
pnpm gcal:weekly-reconcile --days=28       # look back further
```

It is idempotent. Install the timer from `deploy/agon-calendar-reconcile.*`
(system-wide) or `deploy/user/agon-calendar-reconcile.*` (no sudo). After
upgrading to this version run `pnpm migrate`, then `pnpm gcal:sync` once so every
event has a snapshot of what Agon pushed — reconcile only treats a difference
from that snapshot as your edit, so a changed default slot never looks like one.

## Route suggestions (optional)

If you've set up the OpenRouteService route builder
(`ORS_API_KEY` in `.env.example`, or the `local-ai` profile's self-hosted
ORS), `gcal:sync` automatically attaches 3 diverse suggested routes to each
run event with a distance target, as clickable Google Maps links. Also set
`AGON_HOME_LAT`/`AGON_HOME_LNG` (your home address, geocoded once — this is
PII, keep it in `.env.local` only) so route generation has a start point.

## The Meals calendar follows your meal templates

`pnpm gcal:sync-meals` writes five standing daily events to "Agon Meals"
(breakfast 08:00, lunch 12:30, snack 16:30, dinner 19:00, post-workout 22:15;
times and titles are constants in `services/mealCalendar/slots.ts`). Each
event's description lists that slot's items (`food ×quantity`) from your meal
templates with context `cut_day`: the one named "... Option A" is **Primary**,
"... Option B" is **Secondary**. Other contexts stay off the calendar. Edit a
template (by hand, or by applying a Leonidas proposal) and re-run the command.

- `pnpm gcal:sync-meals --dry-run` prints the planned change per slot and writes
  nothing.
- Idempotent: if nothing differs it makes no Calendar call. A template change is
  one update of the matching event.
- Hand edits win: each event carries a private marker with a fingerprint of
  what Agon last pushed (title, notes, time of day, recurrence). If the event
  no longer matches it you changed it in Calendar, and the sync leaves it alone.
  To hand control back, delete the event and re-run.
- A slot with no items in either template is not created, and an existing event
  is left as it is (the sync never deletes).
- The series ends on `MEAL_RECURRENCE_END_DATE` in `services/mealCalendar/slots.ts`
  (2027-03-31). Change it and re-run to extend; a hand-edited event keeps its
  own end.
- Events made by the old `sync:meal-calendar` script are adopted once instead
  of duplicated. If you delete an Agon-made event by hand, the next run
  recreates it.
