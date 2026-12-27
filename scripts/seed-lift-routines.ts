import { readFileSync } from 'node:fs';
import { loadEnv } from './loadEnv';
import { assertLocalTarget } from './seedGuard';
import { closeDbPool } from '../services/db';
import {
  loadExistingRoutines as loadExisting,
  upsertRoutine,
  type ExistingRoutine as Existing,
} from '../services/liftRoutines';
import {
  RoutineFileSchema,
  describeRoutine,
  withPositions,
  type Routine,
} from '../lib/lifting/routineFile';
import { logger } from '../services/logger';

// MZY-523 — load lifting/physio routines from a gitignored JSON file into
// lift_routines / lift_routine_exercises (the prescriptions are personal and
// never enter the repo). Documented in .claude/rules/premium-parity.md (#4).
//
//   pnpm seed:lift-routines data/lift-routines.local.json            DRY RUN
//   pnpm seed:lift-routines data/lift-routines.local.json --write
//
// Idempotent on (routine code, position). Re-seeding updates the prescription
// (and clears a tombstone) but never touches logged data: lifting_sets keeps
// its measured rest_s, and a routine's `active` flag is only set on creation
// (the physio routine deactivates itself after its end date). Positions the
// file no longer holds are reported, never deleted — sessions reference them.
// Gated by the seed guard; run against a remote DB only with ALLOW_REMOTE_SEED=1.

function report(routines: Routine[], existing: Map<string, Existing>): void {
  for (const r of routines) {
    const have = existing.get(r.code);
    const positions = new Set(withPositions(r).map((e) => e.position));
    const dropped = (have?.positions ?? []).filter((p) => !positions.has(p));
    // eslint-disable-next-line no-console
    console.log(
      `${have ? 'update' : 'create'}  ${describeRoutine(r)}` +
        (dropped.length
          ? `  [positions ${dropped.join(',')} no longer in the file: kept]`
          : ''),
    );
  }
}

async function main(): Promise<void> {
  loadEnv();
  assertLocalTarget('seed-lift-routines');
  const path = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!path)
    throw new Error(
      'seed-lift-routines: pass the routines JSON file as the first argument',
    );
  const write = process.argv.includes('--write');
  const file = RoutineFileSchema.parse(JSON.parse(readFileSync(path, 'utf-8')));

  report(file.routines, await loadExisting());
  if (!write) {
    // eslint-disable-next-line no-console
    console.log('\nDRY RUN — nothing written. Re-run with --write to apply.');
    return;
  }
  for (const r of file.routines) await upsertRoutine(r);
  logger.info('lift routines seeded', {
    job: 'seed-lift-routines',
    routines: file.routines.length,
  });
  // eslint-disable-next-line no-console
  console.log(`\nSeeded ${file.routines.length} routine(s).`);
}

main()
  .catch((err) => {
    logger.error(
      'seed-lift-routines failed',
      { job: 'seed-lift-routines' },
      err,
    );
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
