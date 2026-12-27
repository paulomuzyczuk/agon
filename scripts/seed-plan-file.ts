import { readFileSync } from 'node:fs';
import { loadEnv } from './loadEnv';
import { assertLocalTarget } from './seedGuard';
import { query, closeDbPool } from '../services/db';
import { upsertPlannedSession } from '../services/plannedSessions';
import { computeBlockWeek } from '../lib/training/trainingBlocks';
import {
  PlanFileSchema,
  planWeekNumber,
  staleKeys,
  toSpecs,
  type PlanSession,
  type StoredPlanned,
} from '../lib/training/planFile';
import { logger } from '../services/logger';

// MZY-521 — load a training plan from a gitignored JSON file into
// planned_sessions (the personal plan never enters the repo). Documented in
// .claude/rules/premium-parity.md (#3 Google Calendar sync).
//
//   pnpm seed:plan-file data/plan-2027.local.json                  DRY RUN
//   pnpm seed:plan-file data/plan-2027.local.json --write
//   pnpm seed:plan-file <file> --write --retire-from=2027-01-01 --block=5
//
// Idempotent on plan_key ("<date>:<kind>"): re-running updates the descriptive
// fields and never touches realized state (status, gcal_event_id). With
// --retire-from, planned rows on/after that date that the file no longer holds
// (and that were not completed) are marked 'skipped', so the next `pnpm gcal:sync`
// removes their calendar events. Rows without a plan_key are never touched.
// Gated by the seed guard; run against a remote DB only with ALLOW_REMOTE_SEED=1.

function arg(name: string): string | undefined {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : undefined;
}

async function loadStored(fromISO: string): Promise<StoredPlanned[]> {
  const { rows } = await query<{
    plan_key: string | null;
    d: string;
    status: string;
  }>(
    `SELECT plan_key, to_char(date, 'YYYY-MM-DD') AS d, status
       FROM public.planned_sessions WHERE date >= $1::date`,
    [fromISO],
  );
  return rows.map((r) => ({
    planKey: r.plan_key,
    date: r.d,
    status: r.status,
  }));
}

/** Fixed start times (a race start): the strong priority pins the calendar event. */
async function applyStartTimes(sessions: PlanSession[]): Promise<void> {
  for (const f of sessions.filter((x) => x.start)) {
    await query(
      `UPDATE public.planned_sessions
          SET start_time = $2::time, start_time_priority = 'strong', start_time_reason = $3
        WHERE plan_key = $1`,
      [
        `${f.date}:${f.kind}`,
        f.start,
        f.startReason ?? 'Fixed start time in the plan',
      ],
    );
  }
}

async function main(): Promise<void> {
  loadEnv();
  assertLocalTarget('seed-plan-file');
  const path = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!path)
    throw new Error(
      'seed-plan-file: pass the plan JSON file as the first argument',
    );
  const write = process.argv.includes('--write');

  const file = PlanFileSchema.parse(JSON.parse(readFileSync(path, 'utf-8')));
  const dates = file.sessions.map((s) => s.date).sort();
  // --block=N labels the whole plan as block N with its own week numbers (1…),
  // instead of the program's clamped block/week counter.
  const blockArg = arg('block');
  const specs = toSpecs(file.sessions, (d) =>
    blockArg
      ? { block: Number(blockArg), week: planWeekNumber(d, dates[0]!) }
      : computeBlockWeek(d),
  );
  const retireFrom = arg('retire-from');
  const stale = retireFrom
    ? staleKeys(
        await loadStored(retireFrom),
        new Set(specs.map((s) => s.planKey)),
        retireFrom,
      )
    : [];

  const byKind: Record<string, number> = {};
  for (const s of specs)
    byKind[s.sessionKind] = (byKind[s.sessionKind] ?? 0) + 1;
  // eslint-disable-next-line no-console
  console.log(
    `${specs.length} sessions ${dates[0]} → ${dates.at(-1)} ${JSON.stringify(byKind)}; ` +
      `${stale.length} stored planned row(s) to retire${retireFrom ? ` from ${retireFrom}` : ' (no --retire-from)'}`,
  );
  for (const k of stale) {
    // eslint-disable-next-line no-console
    console.log(`  retire ${k}`);
  }
  if (!write) {
    // eslint-disable-next-line no-console
    console.log('\nDRY RUN — nothing written. Re-run with --write to apply.');
    return;
  }
  for (const s of specs) await upsertPlannedSession(s);
  await applyStartTimes(file.sessions);
  if (stale.length > 0) {
    await query(
      `UPDATE public.planned_sessions SET status = 'skipped' WHERE plan_key = ANY($1::text[])`,
      [stale],
    );
  }
  logger.info('plan file seeded', {
    job: 'seed-plan-file',
    sessions: specs.length,
    retired: stale.length,
  });
  // eslint-disable-next-line no-console
  console.log(`\nSeeded ${specs.length} session(s), retired ${stale.length}.`);
}

main()
  .catch((err) => {
    logger.error('seed-plan-file failed', { job: 'seed-plan-file' }, err);
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
