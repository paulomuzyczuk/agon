import { loadEnv } from './loadEnv';
import { closeDbPool } from '../services/db';
import {
  syncMealCalendar,
  describeMealSync,
} from '../services/mealCalendar/sync';
import { logger } from '../services/logger';

// Generate the "Agon Meals" calendar from the usual-meal templates (context
// cut_day, Option A = Primary, Option B = Secondary). Idempotent: a re-run with
// unchanged templates makes no calendar call; an event edited by hand in
// Calendar is left alone. Requires `pnpm gcal:auth` first.
//
//   pnpm gcal:sync-meals              # create / update the 5 daily events
//   pnpm gcal:sync-meals --dry-run    # print the planned changes; writes nothing

async function main(): Promise<void> {
  loadEnv();
  const dryRun = process.argv.includes('--dry-run');
  const result = await syncMealCalendar({ dryRun });
  // eslint-disable-next-line no-console
  console.log(`\n${describeMealSync(result)}\n`);
}

main()
  .catch((err) => {
    logger.error('gcal:sync-meals failed', { job: 'gcal-sync-meals' }, err);
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
