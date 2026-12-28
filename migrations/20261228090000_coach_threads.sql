-- MZY-661 (Leonidas 1/3): conversations with the coaching bot.
--
-- Server-only on purpose, not part of the local-first sync: the model runs on the
-- server, so the chat is online-only anyway, and a synced copy would put health-
-- adjacent questions on a second place (the device replica). The tables are also
-- hidden from the read-only roles (MCP run_sql, dbt, Lightdash): a conversation is
-- the athlete's private notebook, not analytics input.
-- EXPAND only: two new tables.

CREATE TABLE public.coach_threads (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_coach_threads_updated ON public.coach_threads (updated_at DESC);
CREATE TRIGGER trg_coach_threads_touch BEFORE UPDATE ON public.coach_threads
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.coach_messages (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id      UUID NOT NULL REFERENCES public.coach_threads(id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content        TEXT NOT NULL DEFAULT '',
  outcome        TEXT CHECK (outcome IN ('pending', 'answered', 'vault_empty', 'withheld', 'failed')),
  model_provider TEXT,
  model_id       TEXT,
  remote         BOOLEAN,
  sources        JSONB NOT NULL DEFAULT '[]'::jsonb,
  prompt_id      TEXT,
  prompt_version TEXT,
  duration_ms    INTEGER CHECK (duration_ms >= 0),
  error          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((role = 'user' AND outcome IS NULL) OR (role = 'assistant' AND outcome IS NOT NULL))
);
CREATE INDEX idx_coach_messages_thread ON public.coach_messages (thread_id, created_at);
-- The monthly count of remote answers (the spend indicator and the optional cap).
CREATE INDEX idx_coach_messages_remote ON public.coach_messages (created_at) WHERE remote;
CREATE TRIGGER trg_coach_messages_touch BEFORE UPDATE ON public.coach_messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

COMMENT ON TABLE public.coach_threads IS
  'A conversation with the coaching bot (Leonidas). Server-only, not synced, hidden from the read-only roles.';
COMMENT ON COLUMN public.coach_threads.id IS 'Thread identifier.';
COMMENT ON COLUMN public.coach_threads.title IS 'Short title, the first question clipped to 120 characters.';
COMMENT ON COLUMN public.coach_threads.created_at IS 'When the first question was asked.';
COMMENT ON COLUMN public.coach_threads.updated_at IS 'Last change; the thread list is ordered by it, newest first.';

COMMENT ON TABLE public.coach_messages IS
  'One message of a coach thread: the athlete''s question or Leonidas'' reply, with the model that wrote the reply.';
COMMENT ON COLUMN public.coach_messages.id IS 'Message identifier.';
COMMENT ON COLUMN public.coach_messages.thread_id IS 'The thread the message belongs to; deleting the thread deletes its messages.';
COMMENT ON COLUMN public.coach_messages.role IS 'user = the athlete''s question; assistant = a reply.';
COMMENT ON COLUMN public.coach_messages.content IS 'The text. Empty on an assistant row until the model has answered.';
COMMENT ON COLUMN public.coach_messages.outcome IS
  'Assistant rows only. pending = the model is working; answered = a model wrote it; vault_empty = the vault had nothing, no model was called; withheld = the model''s answer was not shown (numbers not in the vault pages); failed = the model did not answer (see error).';
COMMENT ON COLUMN public.coach_messages.model_provider IS 'Provider of the model that wrote the reply (ollama, claude-cli, anthropic). NULL when no model was called.';
COMMENT ON COLUMN public.coach_messages.model_id IS 'Model name as the provider knows it. NULL when no model was called.';
COMMENT ON COLUMN public.coach_messages.remote IS
  'True when the model runs outside this machine (a third party got the question and the vault excerpts). The count of these rows in a month is the spend indicator. NULL when no model was called.';
COMMENT ON COLUMN public.coach_messages.sources IS 'Vault pages the reply cites, a JSON array of page names; only pages that were sent to the model.';
COMMENT ON COLUMN public.coach_messages.prompt_id IS 'Id of the versioned prompt template that framed the reply.';
COMMENT ON COLUMN public.coach_messages.prompt_version IS 'Version of that prompt template.';
COMMENT ON COLUMN public.coach_messages.duration_ms IS 'Milliseconds from the question to the stored reply.';
COMMENT ON COLUMN public.coach_messages.error IS 'Why a failed reply failed (never the question or answer text).';
COMMENT ON COLUMN public.coach_messages.created_at IS 'When the message was written.';
COMMENT ON COLUMN public.coach_messages.updated_at IS 'Last change (a pending reply is updated when the model answers).';

DO $$
DECLARE
  t text;
  role_name text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coach_threads', 'coach_messages'] LOOP
    FOREACH role_name IN ARRAY ARRAY['mcp_reader', 'dbt_writer', 'lightdash_reader'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;
