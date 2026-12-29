-- MZY-670: goal races. The events the season is built around (the JJP Sherry
-- Maraton, the Ultramaratona Sergipe), as rows instead of dated sessions nothing
-- reads.
--
-- A race has no date or start time of its own: it points at its planned session,
-- and the session (with its adjustment overlay) is the one home of both, so a move
-- in Calendar, in `session:adjust` or in the plan file moves the race with it. What
-- the race adds is the time zone the start time is read in (planned_sessions has
-- none, and the calendar mapping assumed the athlete's own), the official distance,
-- kind, priority, goal time and status.
--
-- Server-side only: no sync columns, not in the phone replica (lib/sync/schema.ts).
-- The athlete does not edit it offline, and Home gets it through /api/home.
-- EXPAND only: one new table.

CREATE TABLE public.goal_races (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
  name               TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  kind               TEXT NOT NULL
                       CHECK (kind IN ('marathon', 'ultra', 'half_marathon', 'road', 'other')),
  priority           TEXT NOT NULL CHECK (priority IN ('A', 'B', 'C')),
  location           TEXT CHECK (length(location) <= 120),
  -- IANA zone of the venue. Validated by the app (services/goalRaces.ts); Postgres
  -- would accept only its own zone names, which is the same list but not the one
  -- the calendar sends.
  time_zone          TEXT NOT NULL CHECK (length(time_zone) BETWEEN 3 AND 64),
  distance_km        NUMERIC(6,2) NOT NULL CHECK (distance_km > 0),
  goal_time_s        INT CHECK (goal_time_s > 0),
  status             TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'done', 'dns')),
  -- One race per session. The calendar event is the session's own gcal_event_id.
  planned_session_id UUID NOT NULL UNIQUE REFERENCES public.planned_sessions(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_goal_races_touch BEFORE UPDATE ON public.goal_races
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

COMMENT ON TABLE public.goal_races IS
  'Goal races (MZY-670). Date and start time are the planned session''s (resolved with its adjustment); the race holds the venue time zone, official distance, kind, priority A/B/C, goal time and status.';
COMMENT ON COLUMN public.goal_races.time_zone IS 'IANA zone the start time is read in (Europe/Madrid, America/Maceio). Passed to the calendar event so a 23:30 start is 23:30 where the race is.';
COMMENT ON COLUMN public.goal_races.goal_time_s IS 'Goal finishing time in seconds, or NULL when there is none.';
COMMENT ON COLUMN public.goal_races.planned_session_id IS 'The planned session this race is. Its date, start time and calendar event are the race''s.';
