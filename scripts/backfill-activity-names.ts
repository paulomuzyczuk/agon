import { readFileSync, writeFileSync } from 'fs';
import { loadEnv } from './loadEnv';
import { closeDbPool } from '../services/db';
import { logger } from '../services/logger';
import {
  parseBackfillArgs,
  parseBackfillCsv,
  toBackfillCsv,
  type BackfillRow,
} from '../lib/activityNameBackfill';
import { applyNames, listUnnamed } from '../services/activityNameBackfill';

// MZY-509 — give the runs and rides saved before MZY-507 a title. Documented
// in .claude/rules/live-recording.md ("Activity title").
//
//   pnpm names:backfill                      dry run: print every proposal
//   pnpm names:backfill --csv=names.csv      …and save them for review/editing
//   pnpm names:backfill --write              persist the generated names
//   pnpm names:backfill --apply-csv=names.csv --write
//                                            persist the (edited) CSV instead
//
// Only rows whose name IS NULL are ever touched — a title the athlete typed is
// never overwritten, and a re-run changes nothing. DRY RUN unless --write.

async function proposals(applyCsv: string | undefined) {
  if (applyCsv) return parseBackfillCsv(readFileSync(applyCsv, 'utf-8'));
  return [...(await listUnnamed('ride')), ...(await listUnnamed('run'))];
}

async function main(): Promise<void> {
  loadEnv();
  const args = parseBackfillArgs(process.argv.slice(2));
  const items = await proposals(args.applyCsv);
  if (args.csvOut && !args.applyCsv) {
    writeFileSync(args.csvOut, toBackfillCsv(items as BackfillRow[]));
  }
  for (const it of items) {
    // eslint-disable-next-line no-console
    console.log(`${it.type.padEnd(4)} ${it.id}  ${it.name}`);
  }
  logger.info('activity name backfill', {
    job: 'names-backfill',
    n: items.length,
  });
  if (!args.write) {
    // eslint-disable-next-line no-console
    console.log(
      `\nDRY RUN — ${items.length} proposal(s), nothing written. Re-run with --write to persist.`,
    );
    return;
  }
  const changed = await applyNames(items);
  // eslint-disable-next-line no-console
  console.log(
    `\nNamed ${changed} of ${items.length} (others already had a name).`,
  );
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
