import { loadEnv } from './loadEnv';
import { closeDbPool } from '../services/db';
import { settleGoalRaces } from '../services/goalRaces';
import { logger } from '../services/logger';

// Link each goal race that has been run to its recorded run and mark it done (MZY-670).
// Idempotent; a step of `pnpm sync:all`. Writes only goal_races.
//
//   pnpm races:settle

async function main(): Promise<void> {
  loadEnv();
  const settled = await settleGoalRaces(new Date());
  logger.info('goal races settled', {
    job: 'settle-goal-races',
    count: settled.length,
    settled,
  });
}

main()
  .catch((err) => {
    logger.error('settle-goal-races failed', {
      job: 'settle-goal-races',
      err: String(err),
    });
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
