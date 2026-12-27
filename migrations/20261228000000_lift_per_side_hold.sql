-- Per-side timed sets (MZY-619). Side planks are "3 x 40 s per side": one set
-- is a hold on each side. duration_s keeps the first side (or the only hold of a
-- non-per-side set); the second side is stored here. EXPAND only: a new
-- nullable column on a table already in the local-first sync (the sync_stamp
-- trigger stamps it like every other field).
ALTER TABLE public.lifting_sets
  ADD COLUMN duration_other_side_s INT CHECK (duration_other_side_s >= 0);

COMMENT ON COLUMN public.lifting_sets.duration_other_side_s IS
  'Per-side timed sets: seconds held on the second side. duration_s is the first side. NULL for sets that are not per-side.';
