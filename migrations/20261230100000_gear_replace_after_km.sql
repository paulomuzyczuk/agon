-- MZY-689: the distance a shoe is replaced at, for the wear bar on the Gear page.
-- NULL means "use the default" (700 km for a shoe, lib/gear.ts DEFAULT_SHOE_REPLACE_KM); a number
-- overrides it for that one item. Bikes and sensors show no bar whatever it holds.
-- EXPAND only: one nullable column, nothing is rewritten or backfilled.
ALTER TABLE public.gear
  ADD COLUMN replace_after_km INT CHECK (replace_after_km > 0);

COMMENT ON COLUMN public.gear.replace_after_km IS
  'Distance in km after which this item is replaced; NULL = the category default (700 km for shoes, none otherwise).';
