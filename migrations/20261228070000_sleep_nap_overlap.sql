-- MZY-653: log a nap. The manual-vs-ingested rule in sleep_sessions_effective was per
-- DATE: a manual session was dropped when the device feed had ANY session that day,
-- so a manual nap next to a feed night (or a manual night next to a feed nap) was
-- silently ignored. It is now by OVERLAP IN TIME: a manual session is dropped only
-- when an ingested session overlaps its span, so the same sleep is never counted
-- twice and different sleeps both count. A session without times (either side) falls
-- back to the old same-date rule. Same columns as before, so this is a plain
-- CREATE OR REPLACE VIEW (expand-only: no table or column changes).

CREATE OR REPLACE VIEW public.sleep_sessions_effective AS
SELECT s.id, s.date, s.source, s.start_at, s.end_at, s.is_main_sleep,
       s.minutes_asleep, s.minutes_awake, s.time_in_bed, s.efficiency,
       s.deep_min, s.light_min, s.rem_min, s.wake_min
  FROM public.sleep_sessions s
 WHERE s.deleted_at IS NULL
   AND (s.source <> 'manual'
        OR NOT EXISTS (
             SELECT 1 FROM public.sleep_sessions i
              WHERE i.source <> 'manual' AND i.deleted_at IS NULL
                AND i.minutes_asleep > 0
                AND CASE
                      WHEN s.start_at IS NOT NULL AND s.end_at IS NOT NULL
                       AND i.start_at IS NOT NULL AND i.end_at IS NOT NULL
                      THEN i.start_at < s.end_at AND i.end_at > s.start_at
                      ELSE i.date = s.date
                    END));

COMMENT ON VIEW public.sleep_sessions_effective IS
  'The sleep sessions that count: not deleted, and a manual session only when no ingested session overlaps it in time (the measured sleep wins, so hours are never doubled; a manual nap next to a measured night, or the reverse, both count). Sessions without times fall back to the same date. Day-level sleep is the SUM of a date''s rows here, naps included.';
