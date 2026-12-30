-- MZY-670 (2/2): the recorded run that was the race. Set once by
-- services/goalRaces.ts settleGoalRaces, which matches on the start instant and the
-- distance, and flips the status to 'done'. EXPAND only: one nullable column.
ALTER TABLE public.goal_races
  ADD COLUMN result_run_id UUID REFERENCES public.runs(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.goal_races.result_run_id IS
  'The recorded run that was this race (matched on start instant and distance), or NULL while the race is still ahead or was not run.';
