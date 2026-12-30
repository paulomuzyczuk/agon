import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { z } from 'zod';
import { loadEnv } from './loadEnv';
import { assertLocalTarget } from './seedGuard';
import { closeDbPool } from '../services/db';
import { goalRaceSpecSchema, upsertGoalRace } from '../services/goalRaces';
import { logger } from '../services/logger';

// Seed the goal races (MZY-670) from a PRIVATE config file, same pattern as
// seed-nutrition-goals: goal times and venues are the athlete's own, so they live in
// config/goal-races.local.json (gitignored); config/goal-races.example.json is the
// template. Each race links to its planned session by date, so run the plan seed
// first. Idempotent on slug. Pins the start time on the session; changes nothing in
// Google Calendar (that is `pnpm gcal:sync`, run by hand).
//
//   pnpm seed:goal-races

async function main(): Promise<void> {
  loadEnv();
  assertLocalTarget('seed-goal-races');

  const path = resolve(process.cwd(), 'config/goal-races.local.json');
  if (!existsSync(path)) {
    throw new Error(
      `seed-goal-races: no races file at ${path}. Copy config/goal-races.example.json there and fill in your races.`,
    );
  }
  const races = z
    .array(goalRaceSpecSchema)
    .parse(JSON.parse(readFileSync(path, 'utf8')));
  for (const spec of races) {
    const race = await upsertGoalRace(spec);
    logger.info('goal race seeded', {
      job: 'seed-goal-races',
      slug: race.slug,
      date: race.date,
      startInstant: race.startInstant,
    });
  }
}

main()
  .catch((err) => {
    logger.error('seed-goal-races failed', {
      job: 'seed-goal-races',
      err: String(err),
    });
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
