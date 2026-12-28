-- MZY-649: reminders the athlete builds in the app (for example "log last night's
-- sleep every day at 09:00", "weigh yourself every Wednesday at 19:00").
--
-- notification_rules are athlete-authored, so they carry the local-first sync
-- columns (a rule made offline replays, and survives a restore). notification_log
-- is written only by the server's reminder loop: one row per (rule, scheduled
-- instant), which is both the history and the idempotency key, so a restart or a
-- second loop can never send the same reminder twice.
-- EXPAND only: two new tables.

CREATE TABLE public.notification_rules (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  message      TEXT CHECK (length(message) <= 500),
  days_of_week SMALLINT[] NOT NULL DEFAULT '{}'
               CHECK (days_of_week <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  once_date    DATE,
  time_of_day  TIME NOT NULL,
  skip_if      TEXT NOT NULL DEFAULT 'none'
               CHECK (skip_if IN ('none', 'sleep_logged', 'weight_logged')),
  link         TEXT CHECK (link ~ '^/[A-Za-z0-9/_#-]*$'),
  channels     TEXT[] NOT NULL DEFAULT '{telegram}'
               CHECK (channels <@ ARRAY['telegram', 'device']::text[] AND cardinality(channels) >= 1),
  enabled      BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  sync_seq     BIGINT,
  field_hlc    JSONB NOT NULL DEFAULT '{}'::jsonb,
  edit_origin  TEXT NOT NULL DEFAULT 'human' CHECK (edit_origin IN ('human', 'machine')),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX idx_notification_rules_sync_seq ON public.notification_rules (sync_seq);
CREATE TRIGGER trg_notification_rules_touch BEFORE UPDATE ON public.notification_rules
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER sync_stamp BEFORE INSERT OR UPDATE ON public.notification_rules
  FOR EACH ROW EXECUTE FUNCTION public.sync_stamp();

CREATE TABLE public.notification_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id       UUID NOT NULL REFERENCES public.notification_rules(id),
  title         TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  channel       TEXT NOT NULL CHECK (channel IN ('telegram', 'device')),
  status        TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  detail        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (rule_id, scheduled_for, channel)
);
CREATE INDEX idx_notification_log_created ON public.notification_log (created_at DESC);
CREATE TRIGGER trg_notification_log_touch BEFORE UPDATE ON public.notification_log
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

GRANT SELECT ON public.notification_rules TO dbt_writer;
GRANT SELECT ON public.notification_log TO dbt_writer;

COMMENT ON TABLE public.notification_rules IS
  'Reminders the athlete builds: a title and message, a schedule (every day, chosen weekdays or one date, at a local time of day), an optional skip rule, an optional link into the app, and the channels to deliver on. Evaluated in the athlete''s own time zone by the bot''s reminder loop.';
COMMENT ON COLUMN public.notification_rules.id IS 'Row id (UUID). Devices may supply it, so a replayed write is a no-op.';
COMMENT ON COLUMN public.notification_rules.title IS 'Short heading of the reminder, 1 to 120 characters.';
COMMENT ON COLUMN public.notification_rules.message IS 'Optional body text, up to 500 characters.';
COMMENT ON COLUMN public.notification_rules.days_of_week IS 'Weekdays it fires on, 0 = Sunday to 6 = Saturday; empty means every day. Ignored when once_date is set.';
COMMENT ON COLUMN public.notification_rules.once_date IS 'When set, the reminder fires once, on this local date, instead of by weekday.';
COMMENT ON COLUMN public.notification_rules.time_of_day IS 'Local wall-clock time it fires at, in the athlete''s time zone (follows daylight saving).';
COMMENT ON COLUMN public.notification_rules.skip_if IS 'Skip when the thing it asks for is already done: none, sleep_logged (last night has sleep data) or weight_logged (a weight was logged that day).';
COMMENT ON COLUMN public.notification_rules.link IS 'Optional path inside the app the reminder points to, for example /wellness#log-sleep. Must start with a slash.';
COMMENT ON COLUMN public.notification_rules.channels IS 'Where to deliver: telegram (the bot) and/or device (a notification on the phone, MZY-654).';
COMMENT ON COLUMN public.notification_rules.enabled IS 'False pauses the reminder without deleting it.';
COMMENT ON COLUMN public.notification_rules.created_at IS 'When the row was created (device time for offline writes).';
COMMENT ON COLUMN public.notification_rules.updated_at IS 'When the row last changed; set by trigger.';
COMMENT ON COLUMN public.notification_rules.sync_seq IS 'Monotonic pull cursor for the local-first sync; set by the sync_stamp trigger.';
COMMENT ON COLUMN public.notification_rules.field_hlc IS 'Per-field hybrid logical clock stamps ({field: {hlc, origin}}) the sync merge compares.';
COMMENT ON COLUMN public.notification_rules.edit_origin IS 'Origin of the latest write: human or machine.';
COMMENT ON COLUMN public.notification_rules.deleted_at IS 'Soft-delete tombstone so a delete can replicate; readers filter deleted_at IS NULL.';

COMMENT ON TABLE public.notification_log IS
  'One row per reminder occurrence the loop handled: the history, and the idempotency key (a rule fires at most once per scheduled instant and channel). Delivery is at most once: a crash after the row is written and before the send loses that occurrence rather than sending it twice.';
COMMENT ON COLUMN public.notification_log.id IS 'Row id (UUID).';
COMMENT ON COLUMN public.notification_log.rule_id IS 'The rule that fired (notification_rules.id).';
COMMENT ON COLUMN public.notification_log.title IS 'The rule''s title when it fired, so the history still reads after the rule is edited or deleted.';
COMMENT ON COLUMN public.notification_log.scheduled_for IS 'The instant the occurrence was due.';
COMMENT ON COLUMN public.notification_log.channel IS 'telegram or device.';
COMMENT ON COLUMN public.notification_log.status IS 'pending (claimed, not finished), sent, skipped (the skip rule applied) or failed (the send raised).';
COMMENT ON COLUMN public.notification_log.detail IS 'Why it was skipped or failed.';
COMMENT ON COLUMN public.notification_log.created_at IS 'When the occurrence was claimed.';
COMMENT ON COLUMN public.notification_log.updated_at IS 'When the row last changed; set by trigger.';
