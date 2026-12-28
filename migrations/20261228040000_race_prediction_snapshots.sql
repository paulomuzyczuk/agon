-- MZY-645: a weekly snapshot of every race prediction, so the history is visible.
--
-- public.race_predictions holds only the CURRENT fit (label is its primary key and each
-- run overwrites it). This table keeps one row per (week, distance) of what was
-- predicted that week, written once and never modified by a later fit: the sync job
-- inserts with ON CONFLICT DO NOTHING, so the first run of a week wins.
-- EXPAND-only. dbt reads it as a source (analytics/models/staging/_sources.yml).

CREATE TABLE public.race_prediction_snapshots (
  snapshot_date DATE        NOT NULL,
  label         TEXT        NOT NULL,
  distance_m    INT         NOT NULL CHECK (distance_m > 0),
  predicted_s   INT         NOT NULL CHECK (predicted_s > 0),
  low_s         INT         NOT NULL CHECK (low_s > 0),
  high_s        INT         NOT NULL CHECK (high_s > 0),
  riegel_self_s INT         NOT NULL CHECK (riegel_self_s > 0),
  vdot_s        INT                  CHECK (vdot_s > 0),
  extrapolated  BOOLEAN     NOT NULL,
  fit_k         NUMERIC(6,4) NOT NULL,
  fit_r2        NUMERIC(6,4) NOT NULL,
  n_pairs       INT         NOT NULL CHECK (n_pairs >= 0),
  ref_vdot      NUMERIC(5,2),
  reconstructed BOOLEAN     NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (snapshot_date, label),
  -- a snapshot date is always the Monday of its (athlete-local) week
  CONSTRAINT race_prediction_snapshots_monday CHECK (EXTRACT(ISODOW FROM snapshot_date) = 1)
);

COMMENT ON TABLE public.race_prediction_snapshots IS
  'Weekly snapshot of the race predictions: what was predicted in each week, per distance. Written once per (week, distance) by the sync job; never updated by a later fit. Rows with reconstructed = true were recomputed afterwards from the best efforts known at that time.';
COMMENT ON COLUMN public.race_prediction_snapshots.snapshot_date IS 'Monday of the athlete-local week the snapshot stands for.';
COMMENT ON COLUMN public.race_prediction_snapshots.label IS 'Distance name, for example 10K or Half-Marathon.';
COMMENT ON COLUMN public.race_prediction_snapshots.predicted_s IS 'Headline predicted time in seconds (self-calibrated Riegel).';
COMMENT ON COLUMN public.race_prediction_snapshots.low_s IS 'Fast end of the error band, in seconds.';
COMMENT ON COLUMN public.race_prediction_snapshots.high_s IS 'Slow end of the error band, in seconds.';
COMMENT ON COLUMN public.race_prediction_snapshots.extrapolated IS 'True when the distance is longer than every best effort the fit used.';
COMMENT ON COLUMN public.race_prediction_snapshots.fit_k IS 'Riegel exponent fitted that week from the athlete''s own best efforts.';
COMMENT ON COLUMN public.race_prediction_snapshots.reconstructed IS 'True when the row was recomputed later from the best efforts known at that date, not taken live.';

GRANT SELECT ON public.race_prediction_snapshots TO dbt_writer;
