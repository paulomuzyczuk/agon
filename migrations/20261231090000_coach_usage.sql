-- MZY-764: a log of the tokens each Coach answer used, so the owner can see per month and per
-- model what Agon's own requests cost in allowance.
--
-- Numbers and the model id only. No question, excerpt or answer is stored here (those live in
-- coach_messages), and no money figure exists: the Claude CLI's cost field is an estimate, not
-- a bill, and is dropped by the host service before it reaches the app.
--
-- Server-only like the other coach tables: not synced (no sync columns), hidden from the
-- read-only roles. Its own table (not columns on coach_messages) so that deleting a thread
-- does not erase the month's totals: message_id is set to NULL, the numbers stay.
-- EXPAND only: one new table.

CREATE TABLE public.coach_usage (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id            UUID REFERENCES public.coach_messages(id) ON DELETE SET NULL,
  model_provider        TEXT NOT NULL,
  model_id              TEXT NOT NULL,
  remote                BOOLEAN NOT NULL,
  outcome               TEXT NOT NULL CHECK (outcome IN ('answered', 'withheld', 'failed')),
  input_tokens          BIGINT CHECK (input_tokens >= 0),
  output_tokens         BIGINT CHECK (output_tokens >= 0),
  cache_read_tokens     BIGINT CHECK (cache_read_tokens >= 0),
  cache_creation_tokens BIGINT CHECK (cache_creation_tokens >= 0),
  duration_ms           INTEGER CHECK (duration_ms >= 0),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The four counts are all known or all unknown: no half-reported row.
  CHECK ((input_tokens IS NULL) = (output_tokens IS NULL)
     AND (input_tokens IS NULL) = (cache_read_tokens IS NULL)
     AND (input_tokens IS NULL) = (cache_creation_tokens IS NULL))
);
-- One usage row per reply: recording twice for the same message is a no-op.
CREATE UNIQUE INDEX uq_coach_usage_message ON public.coach_usage (message_id);
-- The monthly total by model.
CREATE INDEX idx_coach_usage_created ON public.coach_usage (created_at);

COMMENT ON TABLE public.coach_usage IS
  'Token counts of one Coach model call, counted by Agon from what the provider reported. Numbers, the model id and the outcome only: never question, excerpt or answer text, never a money figure. Not the plan''s own meter, which cannot be read. Server-only, not synced, hidden from the read-only roles.';
COMMENT ON COLUMN public.coach_usage.id IS 'Usage row identifier.';
COMMENT ON COLUMN public.coach_usage.message_id IS 'The reply this call produced. NULL once its thread was deleted: the numbers outlive the conversation.';
COMMENT ON COLUMN public.coach_usage.model_provider IS 'Provider of the model called (ollama, claude-cli).';
COMMENT ON COLUMN public.coach_usage.model_id IS 'Model name as the provider knows it (haiku, sonnet, a local model tag).';
COMMENT ON COLUMN public.coach_usage.remote IS 'True when the model ran outside this machine; false for a local (Ollama) model, kept apart so the two can be compared.';
COMMENT ON COLUMN public.coach_usage.outcome IS 'How the call ended: answered, withheld (the answer was not shown, its tokens were still used) or failed.';
COMMENT ON COLUMN public.coach_usage.input_tokens IS 'Input tokens the provider reported, excluding cached ones. NULL when the provider reported no usage (a failed call, an older host service).';
COMMENT ON COLUMN public.coach_usage.output_tokens IS 'Output tokens the provider reported. NULL when none was reported.';
COMMENT ON COLUMN public.coach_usage.cache_read_tokens IS 'Input tokens read from the prompt cache. NULL when none was reported; always 0 for a local model.';
COMMENT ON COLUMN public.coach_usage.cache_creation_tokens IS 'Input tokens written to the prompt cache. NULL when none was reported; always 0 for a local model.';
COMMENT ON COLUMN public.coach_usage.duration_ms IS 'Milliseconds from the question to the stored reply.';
COMMENT ON COLUMN public.coach_usage.created_at IS 'When the call finished (the month a total belongs to).';

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['mcp_reader', 'dbt_writer', 'lightdash_reader'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON public.coach_usage FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
