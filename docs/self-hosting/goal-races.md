# Goal races (MZY-670)

The events the season is built around: a marathon, an ultra. One row per race in
`goal_races`; seeded from a private file, never from code.

## Set up

1. Plan sessions first: each race needs its planned run (`<date>:run`, from the plan
   file, `pnpm seed:plan-file`).
2. Copy `config/goal-races.example.json` to `config/goal-races.local.json` (gitignored:
   goal times are yours) and fill it in: name, kind, priority A/B/C, venue time zone
   (an IANA name such as `Europe/Madrid`), distance, optional goal time in seconds, the
   session date and the local start time.
3. `pnpm seed:goal-races`. Idempotent on `slug`. It pins the start time on the session
   and changes nothing in Google Calendar.

## What owns what

- **Date and start time belong to the planned session** (with its adjustment overlay).
  The race has no copy: moving the session in Calendar, with `session:adjust` or in the
  plan file moves the race. `services/goalRaces.ts` joins them on read.
- **The race owns the time zone.** `planned_sessions` has none, so the calendar mapping
  read every clock time in the athlete's zone. A session linked to a race is now written
  in the race's zone: 23:30 in `America/Maceio` is 23:30 there (02:30Z the next day), not
  23:30 Berlin. The overnight end (06:30 next day) is unchanged.
- The calendar event is the session's own `gcal_event_id`. A race has none.

## What the pure rules give (`lib/goalRace.ts`)

Start instant, phase on a date (build, taper, race week, race day, past), countdown, the
loading window (three days before, 8/10/10 g/kg), the race-morning timetable (4 h, 2 h,
1 h before, in the race's own clock) and the weigh-in exclusion window (first loading day
to three days after). The diet plan (MZY-666) reads these; nothing here draws a diet UI.

Taper length by priority (A 21 days, B 14, C 7) and the three days of exclusion after a
race are named constants, a starting point rather than advice.

## Not synced to the phone

The table is server-side only: no sync columns, not in `lib/sync/schema.ts`. The athlete
does not edit races offline, and the Home countdown (next PR) comes through `/api/home`,
which the phone already fetches.
