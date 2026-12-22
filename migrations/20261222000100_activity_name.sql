-- Athlete-given activity title (MZY-507). The live-recording Save form lets the
-- athlete name a run or ride before it is saved (Strava-style); NULL = untitled,
-- and the UI falls back to the date. Not a source-owned column: a re-ingest or
-- re-flush that carries no name never overwrites one typed by hand (upserts do
-- not write it; the Save path sets it explicitly).
--
-- EXPAND phase only: one nullable column per table, no backfill.
ALTER TABLE public.runs  ADD COLUMN name TEXT CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 100);
ALTER TABLE public.rides ADD COLUMN name TEXT CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 100);

COMMENT ON COLUMN public.runs.name  IS 'Athlete-given title (MZY-507); NULL = untitled.';
COMMENT ON COLUMN public.rides.name IS 'Athlete-given title (MZY-507); NULL = untitled.';
