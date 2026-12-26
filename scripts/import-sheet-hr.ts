import { readFileSync } from 'node:fs';
import { loadEnv } from './loadEnv';
import { query, closeDbPool } from '../services/db';
import { logger } from '../services/logger';
import { getAthleteProfile } from '../lib/athleteProfile';
import { recomputeDerivedForActivity } from '../services/activityDerived';
import {
  SheetExportSchema,
  planSheetHr,
  type FillableRun,
  type SheetHrPlan,
} from '../lib/sheetHrImport';

// MZY-519 — fill runs.avg_hr from the athlete's "Cardio" sheet where Agon has
// none (the Samsung Health runs of Jan–May came in without HR). Reads the
// gitignored local export (default data/cardio-sheet.local.json; override with
// AGON_CARDIO_SHEET_PATH or a path argument). Documented in
// .claude/rules/run-ingestion.md.
//
//   pnpm tsx scripts/import-sheet-hr.ts            DRY RUN — print the plan
//   pnpm tsx scripts/import-sheet-hr.ts --write    apply, then re-derive
//
// Only runs whose avg_hr IS NULL are touched (a measured HR is never replaced),
// so re-running is a no-op. avg_hr_estimated is set when the sheet's own comment
// says the value was estimated; every fill gets a general_notes provenance line.
// Relative effort, best efforts and training load are recomputed per fill.

const DEFAULT_PATH = 'data/cardio-sheet.local.json';
const NOTE = 'avg_hr from the athlete’s Cardio sheet (imported 2026-12)';

/** Every HR-less run from the day before the first sheet row to the day after the last. */
async function loadFillableRuns(
  from: string,
  to: string,
  timeZone: string,
): Promise<FillableRun[]> {
  const { rows } = await query<{ id: string; d: string; km: number }>(
    `SELECT id::text, to_char(started_at AT TIME ZONE $2, 'YYYY-MM-DD') AS d,
            distance_km::float8 AS km
       FROM public.runs
      WHERE avg_hr IS NULL AND started_at IS NOT NULL
        AND (started_at AT TIME ZONE $2)::date
            BETWEEN ($1::date - 1) AND ($3::date + 1)`,
    [from, timeZone, to],
  );
  return rows.map((r) => ({ id: r.id, date: r.d, distanceKm: r.km }));
}

async function fill(
  id: string,
  avgHr: number,
  estimated: boolean,
): Promise<boolean> {
  const { rowCount } = await query(
    `UPDATE public.runs
        SET avg_hr = $2, avg_hr_estimated = $3,
            general_notes = COALESCE(general_notes, $4), updated_at = now()
      WHERE id = $1::uuid AND avg_hr IS NULL`,
    [id, avgHr, estimated, NOTE],
  );
  return (rowCount ?? 0) > 0;
}

/** The right-hand column of one plan line. */
function describe(p: SheetHrPlan, write: boolean): string {
  if (p.action !== 'fill') return p.action;
  const verb = write ? 'FILL' : 'would fill';
  const flag = p.estimated ? ' (estimated)' : '';
  return `${verb}${flag}  Δ${(p.distDeltaKm ?? 0).toFixed(2)} km`;
}

function report(plans: SheetHrPlan[], write: boolean): void {
  const count = { fill: 0, skip_no_hr: 0, no_match: 0 };
  let estimated = 0;
  for (const p of plans) {
    count[p.action]++;
    if (p.action === 'fill' && p.estimated) estimated++;
    // eslint-disable-next-line no-console
    console.log(
      `${p.row.date}  ${p.row.distanceKm.toFixed(2).padStart(6)} km  hr ${String(p.row.avgHr ?? '—').padStart(3)}  ` +
        describe(p, write),
    );
  }
  // eslint-disable-next-line no-console
  console.log(
    `\n${count.fill} to fill (${estimated} flagged estimated), ${count.skip_no_hr} without HR in the sheet, ` +
      `${count.no_match} with no HR-less run to match (already have HR, or not in Agon).`,
  );
}

/** Writes each planned fill, then re-derives effort and load for that run. */
async function apply(plans: SheetHrPlan[]): Promise<number> {
  let filled = 0;
  for (const p of plans) {
    if (p.action !== 'fill' || !p.runId || p.row.avgHr == null) continue;
    if (!(await fill(p.runId, p.row.avgHr, p.estimated))) continue;
    filled++;
    await recomputeDerivedForActivity('run', p.runId, {
      startMoved: false,
      fromDate: p.row.date,
    });
  }
  return filled;
}

function sheetPath(argv: string[]): string {
  return (
    argv.find((a) => !a.startsWith('--')) ??
    process.env.AGON_CARDIO_SHEET_PATH ??
    DEFAULT_PATH
  );
}

async function main(): Promise<void> {
  loadEnv();
  const argv = process.argv.slice(2);
  const write = argv.includes('--write');
  const { rows } = SheetExportSchema.parse(
    JSON.parse(readFileSync(sheetPath(argv), 'utf-8')),
  );
  const { timeZone } = getAthleteProfile();
  const dates = rows.map((r) => r.date).sort();
  const runs = await loadFillableRuns(dates[0]!, dates.at(-1)!, timeZone);
  const plans = planSheetHr(rows, runs);
  report(plans, write);
  if (!write) {
    // eslint-disable-next-line no-console
    console.log('DRY RUN — nothing written. Re-run with --write to apply.');
    return;
  }
  const filled = await apply(plans);
  logger.info('sheet HR import', { job: 'sheet-hr', filled });
  // eslint-disable-next-line no-console
  console.log(`Filled ${filled} run(s) and re-derived their effort and load.`);
}

main()
  .catch((err) => {
    logger.error('sheet HR import failed', {
      job: 'sheet-hr',
      err: String(err),
    });
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
