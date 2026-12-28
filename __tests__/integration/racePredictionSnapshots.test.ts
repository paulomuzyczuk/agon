import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { mondayOf } from '@/lib/racePredictionHistory';
import {
  insertReconstructedWeek,
  loadSnapshotRows,
  snapshotCurrentPredictions,
} from '@/services/racePredictionSnapshots';
import type { RacePrediction, RiegelFit } from '@/lib/racePrediction';

// MZY-645: the first snapshot of a week wins and a later fit never rewrites it.

const LABELS = ['zz-snap-a', 'zz-snap-b'];
const WEEK = mondayOf('2031-04-09');
const EARLIER = mondayOf('2031-04-02');

async function setCurrent(label: string, predictedS: number) {
  await query(
    `INSERT INTO public.race_predictions
       (label, distance_m, predicted_s, riegel_self_s, low_s, high_s, band_pct, extrapolated,
        fit_k, fit_a, fit_r2, fit_fallback, n_pairs, computed_at)
     VALUES ($1, 5000, $2, $2, $2 - 60, $2 + 60, 0.03, false, 1.1, 1, 0.99, false, 10, now())
     ON CONFLICT (label) DO UPDATE SET predicted_s = $2, riegel_self_s = $2, low_s = $2 - 60, high_s = $2 + 60`,
    [label, predictedS],
  );
}
async function clean() {
  await query(
    `DELETE FROM public.race_prediction_snapshots WHERE label = ANY($1)`,
    [LABELS],
  );
  await query(`DELETE FROM public.race_predictions WHERE label = ANY($1)`, [
    LABELS,
  ]);
}

beforeAll(async () => {
  loadEnv();
  await clean();
});
afterAll(async () => {
  await clean();
  await closeDbPool();
});

it('keeps the first snapshot of a week and ignores later fits', async () => {
  await setCurrent('zz-snap-a', 1500);
  await setCurrent('zz-snap-b', 3100);
  expect(await snapshotCurrentPredictions(WEEK)).toBeGreaterThanOrEqual(2);

  await setCurrent('zz-snap-a', 1400); // a better fit arrives later the same week
  expect(await snapshotCurrentPredictions(WEEK)).toBe(0); // nothing new: the week was taken

  const rows = (await loadSnapshotRows(1000)).filter(
    (r) => LABELS.includes(r.label) && r.snapshotDate === WEEK,
  );
  expect(rows.find((r) => r.label === 'zz-snap-a')!.predictedS).toBe(1500); // history untouched
  expect(rows.every((r) => r.reconstructed === false)).toBe(true);
});

it('adds a later week as a new row and keeps the earlier one', async () => {
  await snapshotCurrentPredictions(mondayOf('2031-04-16'));
  const rows = (await loadSnapshotRows(1000)).filter(
    (r) => r.label === 'zz-snap-a',
  );
  expect(rows.map((r) => [r.snapshotDate, r.predictedS])).toEqual([
    [WEEK, 1500],
    [mondayOf('2031-04-16'), 1400],
  ]);
});

it('stores reconstructed weeks flagged, and never overwrites a live one', async () => {
  const pred = {
    label: 'zz-snap-a',
    distanceM: 5000,
    predictedS: 1600,
    riegelSelfS: 1600,
    riegelGenericS: null,
    vdotS: null,
    lowS: 1540,
    highS: 1660,
    bandPct: 0.03,
    extrapolated: false,
  } as RacePrediction;
  const fit = { k: 1.1, a: 1, r2: 0.99, n: 9, fallback: false } as RiegelFit;
  expect(await insertReconstructedWeek(EARLIER, [pred], fit, null)).toBe(1);
  expect(await insertReconstructedWeek(WEEK, [pred], fit, null)).toBe(0); // live row already there
  const rows = (await loadSnapshotRows(1000)).filter(
    (r) => r.label === 'zz-snap-a',
  );
  expect(rows.find((r) => r.snapshotDate === EARLIER)!.reconstructed).toBe(
    true,
  );
  expect(rows.find((r) => r.snapshotDate === WEEK)!.predictedS).toBe(1500);
});

it('refuses a snapshot date that is not a Monday', async () => {
  await expect(
    query(
      `INSERT INTO public.race_prediction_snapshots
         (snapshot_date, label, distance_m, predicted_s, low_s, high_s, riegel_self_s, extrapolated, fit_k, fit_r2, n_pairs)
       VALUES ('2031-04-10', 'zz-snap-a', 5000, 1500, 1440, 1560, 1500, false, 1.1, 0.99, 9)`,
    ),
  ).rejects.toThrow(/monday/i);
});
