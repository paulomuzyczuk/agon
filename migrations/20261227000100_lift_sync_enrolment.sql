-- Enrol the lifting tables in the local-first sync (MZY-522, milestone 1).
-- Same bookkeeping, backfill and trigger as 20260925000000_local_first_sync.sql
-- (read its header for the why): sync_seq, field_hlc, edit_origin, deleted_at,
-- the sync_seq index and the sync_stamp trigger. Existing Telegram rows are
-- backfilled with a stamp at their created_at, origin 'human'.
-- Every reader of these tables must now filter deleted_at IS NULL.
--
-- EXPAND only: new nullable/defaulted columns and a trigger.

-- touch_updated_at would bump updated_at on the backfill UPDATE; the backfill
-- is bookkeeping, not an edit.
ALTER TABLE public.lifting_sessions DISABLE TRIGGER trg_lifting_sessions_touch;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'lift_routines', 'lift_routine_exercises',
    'lifting_sessions', 'lifting_exercises', 'lifting_sets'
  ] LOOP
    EXECUTE format(
      'ALTER TABLE public.%I
         ADD COLUMN sync_seq BIGINT,
         ADD COLUMN field_hlc JSONB NOT NULL DEFAULT ''{}''::jsonb,
         ADD COLUMN edit_origin TEXT NOT NULL DEFAULT ''human''
           CHECK (edit_origin IN (''human'', ''machine'')),
         ADD COLUMN deleted_at TIMESTAMPTZ', t);

    EXECUTE format(
      'UPDATE public.%I r SET
         sync_seq = nextval(''public.sync_seq_global''),
         field_hlc = (
           SELECT coalesce(jsonb_object_agg(key, jsonb_build_object(
             ''hlc'', lpad(floor(extract(epoch FROM r.created_at) * 1000)::bigint::text, 15, ''0'')
                     || '':000000:backfill'',
             ''origin'', ''human'')), ''{}''::jsonb)
           FROM jsonb_object_keys(to_jsonb(r)) AS key
           WHERE key NOT IN (''id'', ''created_at'', ''updated_at'', ''sync_seq'',
                             ''field_hlc'', ''edit_origin''))', t);

    EXECUTE format('CREATE INDEX %I ON public.%I (sync_seq)', 'idx_' || t || '_sync_seq', t);
    EXECUTE format(
      'CREATE TRIGGER sync_stamp BEFORE INSERT OR UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.sync_stamp()', t);
  END LOOP;
END;
$$;

ALTER TABLE public.lifting_sessions ENABLE TRIGGER trg_lifting_sessions_touch;
