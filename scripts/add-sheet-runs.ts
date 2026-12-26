import { readFileSync } from 'node:fs';
import { loadEnv } from './loadEnv';
import { query, closeDbPool } from '../services/db';
import { logger } from '../services/logger';
import { computeBlockWeek } from '../lib/training/trainingBlocks';
import { upsertRun } from '../services/strava/ingest';
import { recomputeDerivedForActivity } from '../services/activityDerived';
import {
  DISTANCE_TOLERANCE_KM,
  SheetExportSchema,
  sheetRowToRun,
  type SheetRow,
} from '../lib/sheetHrImport';

// MZY-520 — add runs the athlete confirms were real but that no source recorded
// (they exist only in the "Cardio" sheet). Same local export as
// import-sheet-hr.ts. Documented in .claude/rules/run-ingestion.md.
//
//   pnpm tsx scripts/add-sheet-runs.ts --dates=2026-03-31,2026-04-03          DRY RUN
//   pnpm tsx scripts/add-sheet-runs.ts --dates=2026-03-31,2026-04-03 --write
//
// source 'manual', external_id sheet-<date>-<km>, so a re-run updates the same
// row. The sheet has no start time, so started_at stays NULL (no weather fetch,
// no streams); the sheet's temperature/humidity are stored as logged. Refuses a
// sheet row that already has a run within 0.3 km on its date.

const DEFAULT_PATH = 'data/cardio-sheet.local.json';
const NOTE =
  'Logged from the athlete’s Cardio sheet — no source recorded this run, no start time';

async function existingNear(row: SheetRow): Promise<boolean> {
  const { rows } = await query(
    `SELECT 1 FROM public.runs
      WHERE date = $1::date AND abs(distance_km - $2) <= $3 LIMIT 1`,
    [row.date, row.distanceKm, DISTANCE_TOLERANCE_KM],
  );
  return rows.length > 0;
}

async function insert(row: SheetRow): Promise<string> {
  const run = sheetRowToRun(row);
  const { block, week } = computeBlockWeek(run.date);
  const { id } = await upsertRun({
    date: run.date,
    started_at: null,
    start_lat: null,
    start_lng: null,
    block,
    week,
    distance_km: run.distanceKm,
    duration_s: run.durationS,
    avg_hr: run.avgHr,
    max_hr: null,
    avg_pace_s_per_km: run.avgPaceSPerKm,
    elevation_gain_m: null,
    shoe_used: null,
    fueling: null,
    perceived_effort: null,
    pain_location: null,
    pain_onset_km: null,
    general_notes: NOTE,
    strava_activity_id: null,
    external_id: run.externalId,
    source: 'manual',
    origin: null,
    temp_c: run.tempC,
    humidity_pct: run.humidityPct,
    wind_kph: null,
    weather_conditions: null,
  });
  await query(
    `UPDATE public.runs
        SET temp_c = $2, humidity_pct = $3, avg_hr_estimated = $4,
            general_notes = COALESCE(general_notes, $5)
      WHERE id = $1::uuid`,
    [id, run.tempC, run.humidityPct, run.avgHrEstimated, NOTE],
  );
  await recomputeDerivedForActivity('run', id, {
    startMoved: false,
    fromDate: run.date,
  });
  return id;
}

async function main(): Promise<void> {
  loadEnv();
  const argv = process.argv.slice(2);
  const write = argv.includes('--write');
  const dates = argv
    .find((a) => a.startsWith('--dates='))
    ?.slice(8)
    .split(',');
  if (!dates?.length)
    throw new Error('add-sheet-runs: pass --dates=YYYY-MM-DD[,…]');
  const path = process.env.AGON_CARDIO_SHEET_PATH ?? DEFAULT_PATH;
  const { rows } = SheetExportSchema.parse(
    JSON.parse(readFileSync(path, 'utf-8')),
  );

  for (const row of rows.filter((r) => dates.includes(r.date))) {
    if (await existingNear(row)) {
      // eslint-disable-next-line no-console
      console.log(
        `${row.date}  ${row.distanceKm} km  skip — Agon already has this run`,
      );
      continue;
    }
    const run = sheetRowToRun(row);
    // eslint-disable-next-line no-console
    console.log(
      `${row.date}  ${run.distanceKm.toFixed(2)} km  ${run.durationS} s  hr ${run.avgHr ?? '—'}  ` +
        `${run.tempC ?? '—'}°C  ${write ? 'ADD' : 'would add'}`,
    );
    if (write)
      logger.info('sheet run added', {
        job: 'sheet-runs',
        id: await insert(row),
      });
  }
  // eslint-disable-next-line no-console
  if (!write)
    console.log('\nDRY RUN — nothing written. Re-run with --write to apply.');
}

main()
  .catch((err) => {
    logger.error('add sheet runs failed', {
      job: 'sheet-runs',
      err: String(err),
    });
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
