-- Gym & physio companion schema (MZY-522, milestone 1).
--
-- Adds the routine prescriptions (lift_routines, lift_routine_exercises) and
-- the columns the live workout screen records on the existing lifting tables.
-- Telegram rows stay valid: every new column on an existing table is nullable
-- or defaulted, and the only constraint change LOOSENS lifting_sessions.source.
-- EXPAND only: nothing dropped or tightened.

CREATE TABLE public.lift_routines (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        TEXT NOT NULL UNIQUE,            -- 'A' | 'B' | 'C' | 'physio'
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('lift', 'physio')),
  weekdays    SMALLINT[] NOT NULL DEFAULT '{}', -- 1 = Monday .. 7 = Sunday
  ends_on     DATE,                             -- physio: stops after this date
  notes       TEXT,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[])
);
CREATE TRIGGER trg_lift_routines_touch BEFORE UPDATE ON public.lift_routines
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.lift_routine_exercises (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id      UUID NOT NULL REFERENCES public.lift_routines(id) ON DELETE CASCADE,
  position        INT NOT NULL CHECK (position >= 1),
  exercise        TEXT NOT NULL,
  mode            TEXT NOT NULL DEFAULT 'reps' CHECK (mode IN ('reps', 'time')),
  sets            INT NOT NULL CHECK (sets >= 1),
  rep_min         INT CHECK (rep_min >= 0),
  rep_max         INT CHECK (rep_max >= 0),     -- null for timed exercises
  seconds         INT CHECK (seconds >= 0),     -- timed exercises: work seconds
  rest_s          INT NOT NULL DEFAULT 60 CHECK (rest_s >= 0), -- the PRESCRIPTION
  per_side        BOOLEAN NOT NULL DEFAULT FALSE,
  superset_group  TEXT,
  increment_kg    NUMERIC(4,2) CHECK (increment_kg > 0),
  optional        BOOLEAN NOT NULL DEFAULT FALSE,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (routine_id, position),
  CHECK (rep_min IS NULL OR rep_max IS NULL OR rep_min <= rep_max)
);
CREATE INDEX idx_lift_routine_exercises_routine
  ON public.lift_routine_exercises (routine_id);
CREATE TRIGGER trg_lift_routine_exercises_touch BEFORE UPDATE ON public.lift_routine_exercises
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ── lifting_sessions ─────────────────────────────────────────────────────────
ALTER TABLE public.lifting_sessions
  ADD COLUMN started_at         TIMESTAMPTZ,
  ADD COLUMN ended_at           TIMESTAMPTZ,
  ADD COLUMN routine_id         UUID REFERENCES public.lift_routines(id) ON DELETE SET NULL,
  ADD COLUMN planned_session_id UUID REFERENCES public.planned_sessions(id) ON DELETE SET NULL,
  ADD COLUMN knee_check         TEXT CHECK (knee_check IN ('fine', 'sore', 'pain'));

-- Loosening: the in-app workout writes source = 'app'.
ALTER TABLE public.lifting_sessions DROP CONSTRAINT lifting_sessions_source_check;
ALTER TABLE public.lifting_sessions ADD CONSTRAINT lifting_sessions_source_check
  CHECK (source IN ('strava', 'polar', 'telegram', 'manual', 'app'));

-- ── lifting_exercises ────────────────────────────────────────────────────────
ALTER TABLE public.lifting_exercises
  ADD COLUMN routine_exercise_id UUID REFERENCES public.lift_routine_exercises(id) ON DELETE SET NULL,
  ADD COLUMN skipped             BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN swapped_from        TEXT;

-- ── lifting_sets ─────────────────────────────────────────────────────────────
ALTER TABLE public.lifting_sets
  ADD COLUMN started_at       TIMESTAMPTZ,
  ADD COLUMN completed_at     TIMESTAMPTZ,
  ADD COLUMN duration_s       INT CHECK (duration_s >= 0),  -- timed sets (reps stays null)
  ADD COLUMN target_reps      INT CHECK (target_reps >= 0),
  ADD COLUMN target_weight_kg NUMERIC(6,2) CHECK (target_weight_kg >= 0),
  ADD COLUMN hint_weight_kg   NUMERIC(6,2) CHECK (hint_weight_kg >= 0),
  ADD COLUMN hint_reps        INT CHECK (hint_reps >= 0);

COMMENT ON COLUMN public.lifting_sets.rest_s IS
  'Seconds actually rested AFTER this set and BEFORE the next set of the same exercise started (startedAt(n+1) - completedAt(n)). NULL on the last set of an exercise. The measured rest, never the prescription (lift_routine_exercises.rest_s).';
COMMENT ON COLUMN public.lifting_sets.hint_weight_kg IS
  'Progression hint shown when the set was logged; compare with weight_kg/reps to analyse adherence.';
