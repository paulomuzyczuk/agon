import { loadEnv } from './loadEnv';
import { query, closeDbPool } from '../services/db';
import { logger } from '../services/logger';
import { getAthleteProfile } from '../lib/athleteProfile';
import { estimateHrFromPace, fitPaceHrModel } from '../lib/relativeEffort';
import { loadPaceHrPairs } from '../services/relativeEffort';
import { recomputeDerivedForActivity } from '../services/activityDerived';

// MZY-520 — give every 2026 run that still has no average HR an ESTIMATE from
// its pace, using the athlete's own pace→HR line (the same least-squares fit
// relative effort already uses for its 'estimated_pace' tier, fitted on runs
// with a measured HR stream). Documented in .claude/rules/run-ingestion.md.
//
//   pnpm tsx scripts/estimate-run-hr.ts [--year=2026]           DRY RUN
//   pnpm tsx scripts/estimate-run-hr.ts [--year=2026] --write   apply, re-derive
//
// Only avg_hr IS NULL rows are written, always with avg_hr_estimated = true and
// a provenance note, so an estimate stays distinguishable from a measurement and
// is never fed back into the fit. Re-running is a no-op.

const NOTE = 'avg_hr estimated from pace (athlete’s own pace→HR fit)';

interface Row {
  id: string;
  date: string;
  km: number;
  pace: number;
}

async function loadHrLess(year: number): Promise<Row[]> {
  const { rows } = await query<{
    id: string;
    d: string;
    km: number;
    pace: number;
  }>(
    `SELECT id::text, to_char(date, 'YYYY-MM-DD') AS d,
            distance_km::float8 AS km, avg_pace_s_per_km::float8 AS pace
       FROM public.runs
      WHERE avg_hr IS NULL AND avg_pace_s_per_km IS NOT NULL
        AND extract(year FROM date) = $1
      ORDER BY date, started_at`,
    [year],
  );
  return rows.map((r) => ({ id: r.id, date: r.d, km: r.km, pace: r.pace }));
}

async function main(): Promise<void> {
  loadEnv();
  const argv = process.argv.slice(2);
  const write = argv.includes('--write');
  const year = Number(
    argv.find((a) => a.startsWith('--year='))?.slice(7) ?? '2026',
  );
  const profile = getAthleteProfile();
  const model = fitPaceHrModel(await loadPaceHrPairs());
  if (!model)
    throw new Error(
      'estimate-run-hr: too few measured runs to fit a pace→HR model',
    );
  // eslint-disable-next-line no-console
  console.log(
    `pace→HR fit: HR = ${model.a.toFixed(1)} + ${model.b.toFixed(2)}·speed(m/s)  (n=${model.n}, R²=${model.r2.toFixed(2)})\n`,
  );

  let filled = 0;
  for (const r of await loadHrLess(year)) {
    const hr = Math.round(estimateHrFromPace(1000 / r.pace, model, profile));
    const mm = Math.floor(r.pace / 60);
    const ss = String(Math.round(r.pace % 60)).padStart(2, '0');
    // eslint-disable-next-line no-console
    console.log(
      `${r.date}  ${r.km.toFixed(2).padStart(6)} km  ${mm}'${ss}"/km  →  ${hr} bpm`,
    );
    if (!write) continue;
    const { rowCount } = await query(
      `UPDATE public.runs
          SET avg_hr = $2, avg_hr_estimated = true,
              general_notes = COALESCE(general_notes, $3), updated_at = now()
        WHERE id = $1::uuid AND avg_hr IS NULL`,
      [r.id, hr, NOTE],
    );
    if (!rowCount) continue;
    filled++;
    await recomputeDerivedForActivity('run', r.id, {
      startMoved: false,
      fromDate: r.date,
    });
  }
  logger.info('run HR estimate', { job: 'estimate-run-hr', write, filled });
  // eslint-disable-next-line no-console
  console.log(
    write
      ? `\nEstimated ${filled} run(s) and re-derived their effort and load.`
      : '\nDRY RUN — nothing written. Re-run with --write to apply.',
  );
}

main()
  .catch((err) => {
    logger.error('run HR estimate failed', {
      job: 'estimate-run-hr',
      err: String(err),
    });
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
