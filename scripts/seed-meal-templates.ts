import { loadEnv } from './loadEnv';
import { assertLocalTarget } from './seedGuard';
import { closeDbPool } from '../services/db';
import { upsertMealTemplate } from '../services/mealTemplates';
import { SEED_MEAL_TEMPLATES } from '../lib/mealTemplates';
import { logger } from '../services/logger';

// Seed the athlete's usual meals (nutrition decision 2026-08-24), from the
// personal "Diets" Google Sheet. Requires `pnpm seed:foods` to have run first —
// each template item resolves against the foods catalog by name.
//
//   pnpm seed:meals

async function main(): Promise<void> {
  loadEnv();
  assertLocalTarget('seed-meal-templates');
  const kept: string[] = [];
  for (const t of SEED_MEAL_TEMPLATES) {
    if (!(await upsertMealTemplate(t))) kept.push(t.name);
  }
  if (kept.length > 0)
    // eslint-disable-next-line no-console
    console.log(
      `\nKept ${kept.length} template(s) changed by an applied Leonidas proposal, not re-seeded: ${kept.join(', ')}.\n` +
        `To re-seed one, set coach_edited_at to NULL on that template and run this again.\n`,
    );
  logger.info('meal templates seeded', {
    job: 'seed-meal-templates',
    count: SEED_MEAL_TEMPLATES.length - kept.length,
    keptFromCoach: kept.length,
  });
  // eslint-disable-next-line no-console
  console.log(
    `\nSeeded ${SEED_MEAL_TEMPLATES.length - kept.length} meal template(s): ` +
      `${SEED_MEAL_TEMPLATES.filter((t) => !kept.includes(t.name))
        .map((t) => t.name)
        .join(', ')}.\n`,
  );
}

main()
  .catch((err) => {
    logger.error(
      'seed-meal-templates failed',
      { job: 'seed-meal-templates' },
      err,
    );
    process.exitCode = 1;
  })
  .finally(() => closeDbPool());
