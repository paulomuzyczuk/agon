-- MZY-647: an illness log for colds, flus and the like.
--
-- Injuries and illnesses are different things (an injury has a body part and a rehab
-- path; an illness has symptoms, a fever and a clear start and end), so they get their
-- own tables instead of being squeezed into public.injuries. Same shape as injuries /
-- injury_updates on purpose: a parent row plus a dated status timeline, and the same
-- local-first sync bookkeeping (sync_seq, field_hlc, edit_origin, deleted_at, the
-- sync_stamp trigger) so a log made offline replays like every other health entry.
-- Every reader must filter deleted_at IS NULL.
--
-- EXPAND only: two new tables, nothing existing is touched.

CREATE TABLE public.illnesses (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  onset_date    DATE NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'other'
                CHECK (kind IN ('cold', 'flu', 'covid', 'stomach_bug', 'other')),
  severity      INT CHECK (severity BETWEEN 1 AND 10),
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'improving', 'resolved')),
  resolved_date DATE,
  fever_c_max   NUMERIC(3,1) CHECK (fever_c_max BETWEEN 34 AND 43),
  symptoms      TEXT[] NOT NULL DEFAULT '{}',
  tested        TEXT NOT NULL DEFAULT 'none'
                CHECK (tested IN ('none', 'negative', 'positive')),
  test_type     TEXT,
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  sync_seq      BIGINT,
  field_hlc     JSONB NOT NULL DEFAULT '{}'::jsonb,
  edit_origin   TEXT NOT NULL DEFAULT 'human' CHECK (edit_origin IN ('human', 'machine')),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX idx_illnesses_status ON public.illnesses (status);
CREATE INDEX idx_illnesses_onset ON public.illnesses (onset_date);
CREATE INDEX idx_illnesses_sync_seq ON public.illnesses (sync_seq);
CREATE TRIGGER trg_illnesses_touch BEFORE UPDATE ON public.illnesses
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER sync_stamp BEFORE INSERT OR UPDATE ON public.illnesses
  FOR EACH ROW EXECUTE FUNCTION public.sync_stamp();

CREATE TABLE public.illness_updates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  illness_id  UUID NOT NULL REFERENCES public.illnesses(id) ON DELETE CASCADE,
  date        DATE NOT NULL,
  severity    INT CHECK (severity BETWEEN 1 AND 10),
  status      TEXT CHECK (status IN ('active', 'improving', 'resolved')),
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sync_seq    BIGINT,
  field_hlc   JSONB NOT NULL DEFAULT '{}'::jsonb,
  edit_origin TEXT NOT NULL DEFAULT 'human' CHECK (edit_origin IN ('human', 'machine')),
  deleted_at  TIMESTAMPTZ
);
CREATE INDEX idx_illness_updates_illness ON public.illness_updates (illness_id);
CREATE INDEX idx_illness_updates_sync_seq ON public.illness_updates (sync_seq);
CREATE TRIGGER trg_illness_updates_touch BEFORE UPDATE ON public.illness_updates
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER sync_stamp BEFORE INSERT OR UPDATE ON public.illness_updates
  FOR EACH ROW EXECUTE FUNCTION public.sync_stamp();

-- dbt reads both as sources (analytics/models/staging/_sources.yml); mcp_reader already
-- covers every public table through its default privileges.
GRANT SELECT ON public.illnesses        TO dbt_writer;
GRANT SELECT ON public.illness_updates  TO dbt_writer;

COMMENT ON TABLE public.illnesses IS
  'Illness log: one row per cold, flu or similar, from onset to recovery. Distinct from public.injuries (an injury has a body part and a rehab path). A log, not a diagnosis. illness_updates is its dated timeline.';
COMMENT ON COLUMN public.illnesses.id IS 'Row id (UUID). Devices may supply it, so a replayed write is a no-op.';
COMMENT ON COLUMN public.illnesses.onset_date IS 'First day of symptoms (athlete-local date).';
COMMENT ON COLUMN public.illnesses.kind IS 'What it was: cold, flu, covid, stomach_bug or other.';
COMMENT ON COLUMN public.illnesses.severity IS 'How bad it got at its worst, 1 (barely noticeable) to 10 (bedridden). Null when not rated.';
COMMENT ON COLUMN public.illnesses.status IS 'Where it stands now: active, improving or resolved.';
COMMENT ON COLUMN public.illnesses.resolved_date IS 'Day the status became resolved; null while the illness is still going.';
COMMENT ON COLUMN public.illnesses.fever_c_max IS 'Highest body temperature measured, in degrees Celsius; null when no fever was measured.';
COMMENT ON COLUMN public.illnesses.symptoms IS 'Symptoms reported, as a list of short open-text labels (for example sore throat, cough, congestion). Empty when none were noted.';
COMMENT ON COLUMN public.illnesses.tested IS 'Result of any test taken: none (no test), negative or positive.';
COMMENT ON COLUMN public.illnesses.test_type IS 'Kind of test taken (for example antigen or PCR); open text, null when no test.';
COMMENT ON COLUMN public.illnesses.notes IS 'Free-text notes.';
COMMENT ON COLUMN public.illnesses.created_at IS 'When the row was created (device time for offline writes).';
COMMENT ON COLUMN public.illnesses.updated_at IS 'When the row last changed; set by trigger.';
COMMENT ON COLUMN public.illnesses.sync_seq IS 'Monotonic pull cursor for the local-first sync; set by the sync_stamp trigger.';
COMMENT ON COLUMN public.illnesses.field_hlc IS 'Per-field hybrid logical clock stamps ({field: {hlc, origin}}) the sync merge compares.';
COMMENT ON COLUMN public.illnesses.edit_origin IS 'Origin of the latest write: human or machine.';
COMMENT ON COLUMN public.illnesses.deleted_at IS 'Soft-delete tombstone so a delete can replicate; every reader filters deleted_at IS NULL.';

COMMENT ON TABLE public.illness_updates IS
  'Dated status timeline of an illness: one row per check-in, so a course of days is kept without losing history.';
COMMENT ON COLUMN public.illness_updates.id IS 'Row id (UUID). Devices may supply it, so a replayed write is a no-op.';
COMMENT ON COLUMN public.illness_updates.illness_id IS 'The illness this check-in belongs to (public.illnesses.id).';
COMMENT ON COLUMN public.illness_updates.date IS 'Day of the check-in (athlete-local date).';
COMMENT ON COLUMN public.illness_updates.severity IS 'How bad it was that day, 1 to 10; null when not rated.';
COMMENT ON COLUMN public.illness_updates.status IS 'Status reported that day: active, improving or resolved; null when unchanged.';
COMMENT ON COLUMN public.illness_updates.notes IS 'Free-text notes for the day.';
COMMENT ON COLUMN public.illness_updates.created_at IS 'When the row was created (device time for offline writes).';
COMMENT ON COLUMN public.illness_updates.updated_at IS 'When the row last changed; set by trigger.';
COMMENT ON COLUMN public.illness_updates.sync_seq IS 'Monotonic pull cursor for the local-first sync; set by the sync_stamp trigger.';
COMMENT ON COLUMN public.illness_updates.field_hlc IS 'Per-field hybrid logical clock stamps ({field: {hlc, origin}}) the sync merge compares.';
COMMENT ON COLUMN public.illness_updates.edit_origin IS 'Origin of the latest write: human or machine.';
COMMENT ON COLUMN public.illness_updates.deleted_at IS 'Soft-delete tombstone so a delete can replicate; every reader filters deleted_at IS NULL.';
