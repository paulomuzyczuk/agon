# Agon QA — rig setup and scenarios

Read by the `qa-break-it` skill (`~/.claude/skills/qa-break-it`). Project-specific
only: the method, safety rules and edge-case catalogue live in the skill.
No secrets, IPs, pairing codes or personal data in this file.

## Rig

- **Test database:** `agon_test` (same Postgres container as dev; the integration
  suite uses it too). Never write to `agon` (the athlete's real data) from QA.
- **Throwaway server** (rig A), own signing key, test DB, port 3999:

  ```bash
  TURL=$(grep '^DATABASE_URL=' .env.local | cut -d= -f2- | sed 's#/agon$#/agon_test#')
  DATABASE_URL=$TURL pnpm -s seed:lift-routines data/lift-routines.local.json --write   # fixtures into the TEST DB only
  AGON_SESSION_SIGNING_KEY=qa-test-key-0123456789abcdef AGON_WEB_SECRET=qa \
    DATABASE_URL=$TURL MCP_DATABASE_URL=$TURL npx next dev -p 3999 -H 127.0.0.1 > "$SCRATCH/dev.log" 2>&1 &
  COOKIE=$(AGON_KEY=qa-test-key-0123456789abcdef npx tsx -e \
    "import {mintSessionCookie} from './lib/auth/session'; mintSessionCookie(process.env.AGON_KEY!).then(console.log)" | tail -1)
  # cdp.mjs: launch({ base: 'http://127.0.0.1:3999', dir: SCRATCH, cookie: COOKIE, cookieName: 'agon_session' })
  ```

  The first request of each page compiles (wait up to 90 s). The service worker
  only registers in production builds, so offline _page_ loading needs a
  production build (`pnpm build`) — dev only exercises the outbox/replica.

- **Cleanup of the test DB** (narrow): `DELETE FROM lifting_sessions WHERE source = 'app'`,
  `DELETE FROM lift_routines WHERE code IN ('A','B','C','physio')`, any
  `planned_sessions` with a `zz-` `plan_key`.
- **Phone (rig B):** package `dev.agon.app`; the shell loads the self-hosted site
  from the server, so a deploy is all that is needed for new UI (no APK, except
  native-plugin changes). Deploy: `docker compose --env-file .env.local build app`,
  the bot with the voice overlay (`-f docker-compose.yml -f docker-compose.voice.yml`),
  `run --rm app tsx scripts/migrate.ts`, `up -d app bot`.
- **Real data:** reading pages against the real DB is fine; any write (workouts,
  fake sessions) must be labelled `FAKE test data (zz-fake)` and removed on request.
- **Known unrelated failures:** 4 `/maintained` tests in
  `__tests__/integration/telegramHandlers.test.ts` fail on main.

## Lessons from past bugs (check these classes first)

- Replica (IndexedDB) version upgrades: rows of a table the old client had no
  store for were skipped while its cursor advanced; the fix must work for a phone
  at _any_ earlier version (v1 and v2), not only the last one.
- Postgres `jsonb` returns keys in its own order: never compare JSON by
  `JSON.stringify` of objects built elsewhere.
- A `catch {}` that shows nothing hides failures (start-workout error).
- A render can carry a clock tick older than the thing it displays (timer
  showed more than prescribed).
- Grid/flex children overflow unless `min-width: 0` (stepper).

## Gym companion (`/lift`, MZY-522…529)

The athlete's device checklist (run it yourself over adb, or hand it to them):

1. **Offline start, online finish** — open Lift while online once (caches the
   pages), go offline, start a workout, log 2 sets, go online → the chip goes
   "offline · N queued" → "synced"; DB has the session, exercises and both sets.
2. **Kill and resume** — mid-session `am force-stop` / swipe away, reopen →
   Lift shows "Workout in progress"; Resume lands on the same set with the
   same logged sets; the clock keeps the original start.
3. **Sleep during rest** — log a set, lock the phone 3 min, unlock → remaining
   time is right (or `+m:ss` overrun), no crash; the saved `rest_s` after
   starting the next set ≈ your own stopwatch (±1 s).
4. **Full screen** — toggle on/off on the rest screen; overlay covers the page
   (CSS), exits cleanly, state unchanged.
5. **Blink at zero** — digits hide/show exactly 3 times (≈2.4 s), then stay at
   `0:00`… and count `+0:01…`; **no sound, no vibration, no whole-screen
   flash** (check the phone's vibration/sound settings aren't masking it).
6. **Steppers** — weight ±1 on tap, ±2.5 on long press (hold ~0.5 s), number
   field editable (`82.5`, `82,5`, empty, `0`); reps ±1; the first tap after
   long-press does not double-step.
7. **Timed set** — Start → 5 s get-ready → hold timer; Done saves `duration_s`
   ≈ hold time, `reps` null; reload mid-hold resumes the same timer.
8. **Hints** — first set shows the hint chip; after logging, the set row has
   `hint_weight_kg`/`hint_reps`; a set logged below the hint is stored as typed
   (adherence is derived later).
9. **Summary** — finish → numbers match the DB (volume, average rest vs
   prescribed, hints x/y, new bests); knee check saves; Save returns to Today;
   Today no longer shows the unsaved card; the session has `ended_at`,
   `duration_min`, `knee_check`.
10. **Calendar link** — start a routine on its planned day → `planned_session_id`
    set; after `pnpm gcal:weekly-reconcile` (dry run!) the lift shows ✅ with
    duration.

Break-it extras:

- Start the workout twice quickly (double tap) → one session only.
- Start routine B while A is in progress → blocked with a clear message; Discard
  then works and tombstones the session (children vanish from history).
- Swap an exercise to a new name, finish → history keyed by the _new_ name;
  `swapped_from` stored.
- Skip all exercises, finish → summary with 0 sets doesn't divide by zero.
- Add 5 sets to an exercise, log them → set numbers 1…n, no unique-key error.
- Log a set with weight `0` and with `999` → saved as typed; no NaN anywhere.
- Today at 23:59 → 00:01 (midnight): date of the session is the start date.
- Phone timezone ≠ athlete timezone → "today" follows the device.
- Two devices: log on the phone while the PC browser has the page open → both
  converge after sync; no duplicate sets.
- App updated mid-session (new build deployed while a workout is active) → the
  stored session still loads (IndexedDB envelope `version: 1`).
- Replica upgrade: a device whose offline copy is one version behind → after
  update, Today shows routines (re-pull from zero), nothing lost from the outbox.

## Home physio (`/lift/physio`)

- Mon/Wed/Fri card on Today; other days hidden but the page opens.
- "Set done" ×n fills dots; checkbox ticks when complete; header `k / N`.
- Timed item: Start → get-ready → hold → Done; Finish & log disabled until a set exists.
- Reload mid-way → state restored (own key; a lift can run beside it).
- After 2027-04-18 the routine switches itself off (set the device date or test the pure rule).

## Recorder (`/record`, run/ride with pause — MZY-515)

- Start → pause → resume → stop; the saved duration excludes paused time and
  the GPS distance is broken at each pause.
- Kill the app while recording and while paused → unfinished-recording badge
  on the dashboard; Save works; nothing lost (write-ahead buffer).
- Screen off 5 min while recording → samples keep flowing (native wake lock).
- Pause twice quickly; stop while paused; resume after a long pause.
- Offline stop → flushes when online.

## Bottom menu, sub-categories and the sync footer

- Menu: Home · Sports · Body · Insights. Inside a category a chip row above the
  tabs lists its sub-categories (Sports: Lift, Run, Ride, Record, Gear; Body:
  Health, Nutrition, Wellness, Body comp; Insights: Training load, Race
  predictions, Relative effort, Run compliance); the current one is filled.
- A tap on a category opens the sub-category last used there (remembered per
  device), else its first; unknown remembered keys fall back to the default.
- Hidden on `/lift/session`, `/lift/summary`, `/record` and `/login` (chip row too).
- Sync footer: the last thing in every page, above the menu, never covering
  content (scroll to the end of a long page; short pages keep it just above the
  menu). Dot on Home: accent = queued, clay red = failed; the footer shows the
  full line, expandable with Retry / Discard. Seed a failed entry in the
  `agon-outbox` IndexedDB store to test it.
- 320 px wide: the chip row scrolls sideways, the page does not.
- Each tab ≥ 48 px high; clears the Android gesture bar; works one-handed.
- Fonts load offline (airplane mode, cold start): headings Caprasimo, UI Figtree.
- Rest over zero: ring turns sage and full, digits `+0:12`.
- Summary: Save and Discard (Discard tombstones the session; Today shows no
  unsaved card afterwards).
- Rendered text is matched by what the user sees: eyebrow labels are uppercase
  through CSS (`SET 1`, `RESTING`). On a real phone, uiautomator's text tree lags
  the screen by a render or two: verify with screenshots.
- Run design-parity-review on the real phone for contrast and tap targets.
