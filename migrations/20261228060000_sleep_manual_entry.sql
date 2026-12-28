-- MZY-652: log a night of sleep by hand, and keep it in the local-first sync.
--
-- sleep_sessions was fed only by Google Health / Fitbit. This migration:
--   1. enrols it in the local-first sync like the other athlete-authored tables
--      (sync_seq, field_hlc, edit_origin, deleted_at, the sync_stamp trigger; same
--      bookkeeping and backfill as 20261227000100_lift_sync_enrolment.sql), so a
--      night entered offline replays, and a manual night can be deleted;
--   2. adds a free-text notes column;
--   3. adds the view public.sleep_sessions_effective, the ONE place for the rule
--      "a manual night counts only for a date with no ingested night": when the
--      device feed has the night it is the measured one, and adding the manual
--      entry too would double the hours. Readers use the view, not the table.
-- Every existing row is ingested, so it is backfilled with origin 'machine'.
--
-- EXPAND only: new nullable/defaulted columns, a trigger and a view.

ALTER TABLE public.sleep_sessions DISABLE TRIGGER trg_sleep_sessions_touch;

ALTER TABLE public.sleep_sessions
  ADD COLUMN notes TEXT,
  ADD COLUMN sync_seq BIGINT,
  ADD COLUMN field_hlc JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN edit_origin TEXT NOT NULL DEFAULT 'human'
    CHECK (edit_origin IN ('human', 'machine')),
  ADD COLUMN deleted_at TIMESTAMPTZ;

UPDATE public.sleep_sessions r SET
  sync_seq = nextval('public.sync_seq_global'),
  edit_origin = CASE WHEN r.source = 'manual' THEN 'human' ELSE 'machine' END,
  field_hlc = (
    SELECT coalesce(jsonb_object_agg(key, jsonb_build_object(
      'hlc', lpad(floor(extract(epoch FROM r.created_at) * 1000)::bigint::text, 15, '0')
             || ':000000:backfill',
      'origin', CASE WHEN r.source = 'manual' THEN 'human' ELSE 'machine' END)), '{}'::jsonb)
    FROM jsonb_object_keys(to_jsonb(r)) AS key
    WHERE key NOT IN ('id', 'created_at', 'updated_at', 'sync_seq', 'field_hlc', 'edit_origin'));

CREATE INDEX idx_sleep_sessions_sync_seq ON public.sleep_sessions (sync_seq);
CREATE TRIGGER sync_stamp BEFORE INSERT OR UPDATE ON public.sleep_sessions
  FOR EACH ROW EXECUTE FUNCTION public.sync_stamp();

ALTER TABLE public.sleep_sessions ENABLE TRIGGER trg_sleep_sessions_touch;

CREATE VIEW public.sleep_sessions_effective AS
SELECT s.id, s.date, s.source, s.start_at, s.end_at, s.is_main_sleep,
       s.minutes_asleep, s.minutes_awake, s.time_in_bed, s.efficiency,
       s.deep_min, s.light_min, s.rem_min, s.wake_min
  FROM public.sleep_sessions s
 WHERE s.deleted_at IS NULL
   AND (s.source <> 'manual'
        OR NOT EXISTS (
             SELECT 1 FROM public.sleep_sessions i
              WHERE i.date = s.date AND i.source <> 'manual'
                AND i.deleted_at IS NULL AND i.minutes_asleep > 0));

GRANT SELECT ON public.sleep_sessions_effective TO dbt_writer;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_reader') THEN
    GRANT SELECT ON public.sleep_sessions_effective TO mcp_reader;
  END IF;
END;
$$;

COMMENT ON COLUMN public.sleep_sessions.notes IS 'Free-text notes; used by manual entries.';
COMMENT ON COLUMN public.sleep_sessions.sync_seq IS 'Monotonic pull cursor for the local-first sync; set by the sync_stamp trigger.';
COMMENT ON COLUMN public.sleep_sessions.field_hlc IS 'Per-field hybrid logical clock stamps ({field: {hlc, origin}}) the sync merge compares.';
COMMENT ON COLUMN public.sleep_sessions.edit_origin IS 'Origin of the latest write: human (a manual entry) or machine (device feed ingestion).';
COMMENT ON COLUMN public.sleep_sessions.deleted_at IS 'Soft-delete tombstone so a delete can replicate; readers filter deleted_at IS NULL.';

COMMENT ON VIEW public.sleep_sessions_effective IS
  'The sleep sessions that count: not deleted, and a manual night only for a date with no ingested night (the measured one wins, so hours are never doubled). Day-level sleep is the SUM of a date''s rows here.';
COMMENT ON COLUMN public.sleep_sessions_effective.id IS 'sleep_sessions.id.';
COMMENT ON COLUMN public.sleep_sessions_effective.date IS 'Day the sleep belongs to (the morning of waking).';
COMMENT ON COLUMN public.sleep_sessions_effective.source IS 'fitbit, google_health or manual.';
COMMENT ON COLUMN public.sleep_sessions_effective.start_at IS 'When the session began.';
COMMENT ON COLUMN public.sleep_sessions_effective.end_at IS 'When the session ended.';
COMMENT ON COLUMN public.sleep_sessions_effective.is_main_sleep IS 'True for the main night, false for a nap; null when the source does not say.';
COMMENT ON COLUMN public.sleep_sessions_effective.minutes_asleep IS 'Minutes asleep.';
COMMENT ON COLUMN public.sleep_sessions_effective.minutes_awake IS 'Minutes awake in bed.';
COMMENT ON COLUMN public.sleep_sessions_effective.time_in_bed IS 'Minutes in bed.';
COMMENT ON COLUMN public.sleep_sessions_effective.efficiency IS 'Minutes asleep as a percentage of time in bed.';
COMMENT ON COLUMN public.sleep_sessions_effective.deep_min IS 'Deep sleep minutes (null without staging).';
COMMENT ON COLUMN public.sleep_sessions_effective.light_min IS 'Light sleep minutes (null without staging).';
COMMENT ON COLUMN public.sleep_sessions_effective.rem_min IS 'REM sleep minutes (null without staging).';
COMMENT ON COLUMN public.sleep_sessions_effective.wake_min IS 'Awake minutes during staged sleep (null without staging).';
