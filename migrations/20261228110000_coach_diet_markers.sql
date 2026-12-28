-- MZY-662 (Leonidas 3/3): keep a coach-applied diet change from being undone by a re-seed.
--
-- nutrition_goals is seeded from a private JSON file (pnpm seed:nutrition-goals) and
-- meal_templates from lib/mealTemplates.ts (pnpm seed:meals); both seeds overwrite what
-- is in the database. Without a marker, applying a proposal and then re-running a seed
-- would silently put the old value back, the same trap session_adjustments solved for
-- the training plan. The seeds now skip a row the coach changed and say so.
-- EXPAND only: one defaulted column and one nullable column.

ALTER TABLE public.nutrition_goals
  ADD COLUMN source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'coach'));
ALTER TABLE public.meal_templates
  ADD COLUMN coach_edited_at TIMESTAMPTZ;

COMMENT ON COLUMN public.nutrition_goals.source IS
  'seed = set by the seed script from the private goals file; coach = changed by an applied Leonidas proposal, which the seed no longer overwrites.';
COMMENT ON COLUMN public.meal_templates.coach_edited_at IS
  'When an applied Leonidas proposal last changed this template''s items; NULL if never. The meal seed skips a template with this set.';
