import { loadEnv } from './loadEnv';
import { closeDbPool } from '../services/db';
import { logger } from '../services/logger';
import { getAthleteProfile } from '../lib/athleteProfile';
import { athleteLocalParts } from '../lib/time';
import { predictRaces } from '../lib/racePrediction';
import { mondayOf, weekStarts } from '../lib/racePredictionHistory';
import { loadBestEffortPairs } from '../services/racePrediction';
import {
  countEffortRuns,
  earliestEffortDate,
  insertReconstructedWeek,
  snapshotCurrentPredictions,
} from '../services/racePredictionSnapshots';

// Weekly snapshot of every race prediction (MZY-645).
//
//   pnpm rp:snapshot                DRY RUN: say what would be written
//   pnpm rp:snapshot --write        copy the current predictions into this week's snapshot
//   pnpm rp:snapshot --backfill     DRY RUN of the reconstruction of earlier weeks
//   pnpm rp:snapshot --backfill --write
//
// The live snapshot is taken by the daily sync (after rp:backfill); the first run of a
// week wins and later runs change nothing (ON CONFLICT DO NOTHING), so history is never
// rewritten by a later fit. --backfill recomputes each earlier week from the best
// efforts known before that Monday and flags those rows reconstructed = true.

// A week only counts as history when the fit rests on enough independent evidence: runs
// with a best effort on record by then (a single long run alone yields many distance
// buckets, so the pair count cannot tell). With a handful of runs the exponent is noise
// and would draw a misleading trend.
const MIN_RUNS_TO_RECONSTRUCT = 10;

async function takeWeeklySnapshot(
  thisWeek: string,
  write: boolean,
): Promise<void> {
  if (!write) {
    // eslint-disable-next-line no-console
    console.log(
      `DRY RUN: would snapshot the current predictions for the week of ${thisWeek}. Re-run with --write.`,
    );
    return;
  }
  const added = await snapshotCurrentPredictions(thisWeek);
  // eslint-disable-next-line no-console
  console.log(
    added > 0
      ? `Snapshot ${thisWeek}: ${added} rows written.`
      : `Snapshot ${thisWeek}: already taken this week, nothing changed.`,
  );
}

async function reconstructEarlierWeeks(
  thisWeek: string,
  write: boolean,
): Promise<void> {
  const first = await earliestEffortDate();
  if (!first) {
    // eslint-disable-next-line no-console
    console.log('No best efforts on record; nothing to reconstruct.');
    return;
  }
  const weeks = weekStarts(first, thisWeek).filter((w) => w < thisWeek);
  let total = 0;
  for (const week of weeks) {
    if ((await countEffortRuns(week)) < MIN_RUNS_TO_RECONSTRUCT) continue;
    const { fit, vdotRef, predictions } = predictRaces(
      await loadBestEffortPairs(week),
    );
    if (!fit || fit.fallback) continue;
    total += write
      ? await insertReconstructedWeek(week, predictions, fit, vdotRef)
      : predictions.length;
  }
  // eslint-disable-next-line no-console
  console.log(
    `${write ? 'Reconstructed' : 'DRY RUN: would reconstruct'} ${total} rows over ${weeks.length} earlier weeks.${write ? '' : ' Re-run with --write.'}`,
  );
}

async function main(): Promise<void> {
  loadEnv();
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const backfill = args.includes('--backfill');
  const today = athleteLocalParts(
    new Date().toISOString(),
    getAthleteProfile().timeZone,
  ).date;
  const thisWeek = mondayOf(today);
  logger.info('race-prediction snapshot', {
    job: 'rp-snapshot',
    write,
    backfill,
    thisWeek,
  });
  await (backfill
    ? reconstructEarlierWeeks(thisWeek, write)
    : takeWeeklySnapshot(thisWeek, write));
}

main()
  .catch((err) => {
    logger.error(
      'race-prediction snapshot failed',
      { job: 'rp-snapshot' },
      err,
    );
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
