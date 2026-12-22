-- Provenance for hand-estimated ride values. When a measured figure isn't
-- available (a ride logged from memory, no HR strap or watch recording), the
-- athlete may log an estimate in the normal column (e.g. avg_hr). This column
-- names which columns hold such estimates, so they can be told apart from
-- measurements and excluded from anything that must rest on measured data.
-- Mirrors rides.corrected_fields (text[] of column names), but for values
-- that were never measured rather than values the athlete corrected.
--
-- Values are rides column names, e.g. {avg_hr,max_hr}. Empty = everything
-- on the row is measured or source-reported. Written by `pnpm ride:add
-- --hr-estimated`; not touched by source re-ingest (upsertRide never
-- writes it).
--
-- EXPAND phase only: one NOT NULL column with a constant default, so every
-- existing row becomes '{}' without a table rewrite on PG 11+.
ALTER TABLE public.rides
  ADD COLUMN estimated_fields TEXT[] NOT NULL DEFAULT '{}'::text[];

COMMENT ON COLUMN public.rides.estimated_fields IS
  'Names of columns on this row holding hand estimates, not measurements (e.g. {avg_hr,max_hr}). Empty = all values measured or source-reported.';
