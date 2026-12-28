-- MZY-663 (Leonidas 2/3): changes the coaching bot proposes, waiting for the athlete.
--
-- A proposal is a row, not a write: nothing about the plan changes until the athlete
-- taps Apply, and then it goes through session_adjustments like any hand edit. The
-- row keeps what was proposed, why, and what became of it (pending, applied,
-- dismissed, or stale when the session changed before the tap).
--
-- Server-only like the conversation it belongs to (MZY-661): not synced to the
-- phone, and hidden from the read-only roles (MCP run_sql, dbt, Lightdash).
-- EXPAND only: one new table.

CREATE TABLE public.coach_proposals (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id         UUID NOT NULL UNIQUE REFERENCES public.coach_messages(id) ON DELETE CASCADE,
  -- No CHECK on kind: the shapes are validated by zod at the service boundary, and the
  -- diet proposals of MZY-662 add a kind without altering this table.
  kind               TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 40),
  payload            JSONB NOT NULL,
  planned_session_id UUID REFERENCES public.planned_sessions(id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'applied', 'dismissed', 'stale')),
  decided_at         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'pending' AND decided_at IS NULL) OR (status <> 'pending' AND decided_at IS NOT NULL))
);
CREATE INDEX idx_coach_proposals_session ON public.coach_proposals (planned_session_id) WHERE planned_session_id IS NOT NULL;
CREATE TRIGGER trg_coach_proposals_touch BEFORE UPDATE ON public.coach_proposals
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

COMMENT ON TABLE public.coach_proposals IS
  'A change the coaching bot (Leonidas) proposed in a reply. It changes nothing until the athlete applies it. Server-only, not synced, hidden from the read-only roles.';
COMMENT ON COLUMN public.coach_proposals.id IS 'Proposal identifier.';
COMMENT ON COLUMN public.coach_proposals.message_id IS 'The reply that carries the proposal; at most one proposal per reply. Deleting the thread deletes it.';
COMMENT ON COLUMN public.coach_proposals.kind IS 'What is proposed: plan_adjustment (MZY-663); diet kinds come with MZY-662.';
COMMENT ON COLUMN public.coach_proposals.payload IS 'The validated proposal as shown on the card: the session, the values before and after, the reason, the vault pages cited and the conflict note.';
COMMENT ON COLUMN public.coach_proposals.planned_session_id IS 'The planned session a plan_adjustment targets; NULL for other kinds.';
COMMENT ON COLUMN public.coach_proposals.status IS
  'pending = waiting for the athlete; applied = written through session_adjustments; dismissed = Not now; stale = the session changed before the tap, nothing was written.';
COMMENT ON COLUMN public.coach_proposals.decided_at IS 'When the athlete decided, or when it was found stale. NULL while pending.';
COMMENT ON COLUMN public.coach_proposals.created_at IS 'When the reply with the proposal was written.';
COMMENT ON COLUMN public.coach_proposals.updated_at IS 'Last change.';

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['mcp_reader', 'dbt_writer', 'lightdash_reader'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON public.coach_proposals FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
