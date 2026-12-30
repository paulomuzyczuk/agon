import type { PoolClient } from 'pg';
import { query, withTransaction } from './db';
import type { DietContextData } from '../lib/coachContext';
import type { Nutrients } from '../lib/coachNutrients';
import type {
  CatalogFood,
  DietTargets,
  GoalTarget,
  HealthRecords,
  MealItemTarget,
  StoredGoalProposal,
  StoredMealProposal,
} from '../lib/coachDiet';

// Diet side of Leonidas (MZY-662): what he may see of your nutrition, and the two writes an
// applied proposal can make. Read-only until Apply; Apply is claimed first by
// services/coachProposals.ts, so each write below runs once per proposal.

/** The proposal no longer matches what is stored: it was changed after the card was made. */
export class StaleProposal extends Error {}

const MAX_ITEMS = 40;
const MAX_FOODS = 80;

export interface DietLoad {
  targets: DietTargets;
  data: DietContextData;
}

const num = (v: string | number | null): number => Number(v ?? 0);

/** The foods columns that hold the nutrients of one serving (pg returns NUMERIC as a string). */
interface NutrientRow {
  kcal: string;
  protein_g: string;
  carbs_g: string;
  fat_g: string;
}
const perServing = (r: NutrientRow): Nutrients => ({
  kcal: num(r.kcal),
  proteinG: num(r.protein_g),
  carbsG: num(r.carbs_g),
  fatG: num(r.fat_g),
});

async function loadGoals(): Promise<GoalTarget[]> {
  const { rows } = await query<{
    goal_key: string;
    value: string;
    unit: string;
  }>(
    `SELECT goal_key, value, unit FROM public.nutrition_goals ORDER BY goal_key`,
  );
  return rows.map((r) => ({
    goalKey: r.goal_key,
    value: Number(r.value),
    unit: r.unit,
  }));
}

async function loadItems(): Promise<MealItemTarget[]> {
  const { rows } = await query<
    {
      id: string;
      template_id: string;
      template_name: string;
      meal_slot: string;
      food_id: string;
      food_name: string;
      quantity: string;
    } & NutrientRow
  >(
    `SELECT mti.id, mt.id AS template_id, mt.name AS template_name, mti.meal_slot,
            f.id AS food_id, f.name AS food_name, mti.quantity,
            f.kcal, f.protein_g, f.carbs_g, f.fat_g
       FROM public.meal_template_items mti
       JOIN public.meal_templates mt ON mt.id = mti.meal_template_id
       JOIN public.foods f ON f.id = mti.food_id
      ORDER BY mt.name, mti.meal_slot, mti.item_order
      LIMIT ${MAX_ITEMS}`,
  );
  return rows.map((r, i) => ({
    ref: `M${i + 1}`,
    itemId: r.id,
    templateId: r.template_id,
    templateName: r.template_name,
    slot: r.meal_slot,
    foodId: r.food_id,
    foodName: r.food_name,
    quantity: Number(r.quantity),
    per: perServing(r),
  }));
}

async function loadFoods(): Promise<CatalogFood[]> {
  const { rows } = await query<
    {
      id: string;
      name: string;
      serving_qty: string;
      serving_unit: string;
    } & NutrientRow
  >(
    `SELECT id, name, serving_qty, serving_unit, kcal, protein_g, carbs_g, fat_g
       FROM public.foods ORDER BY name LIMIT ${MAX_FOODS}`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    servingQty: Number(r.serving_qty),
    servingUnit: r.serving_unit,
    per: perServing(r),
  }));
}

/** Names only, for the server-side health guard. Never part of a model's input. */
export async function loadHealthRecords(): Promise<HealthRecords> {
  const [conditions, meds] = await Promise.all([
    query<{ condition_type: string; name: string }>(
      `SELECT condition_type, name FROM public.health_conditions WHERE status IN ('active', 'managed')`,
    ),
    query<{ name: string }>(`SELECT name FROM public.medications WHERE active`),
  ]);
  return {
    allergies: conditions.rows
      .filter((c) => c.condition_type === 'allergy')
      .map((c) => c.name),
    conditions: conditions.rows
      .filter((c) => c.condition_type !== 'allergy')
      .map((c) => c.name),
    medications: meds.rows.map((m) => m.name),
  };
}

async function loadIntake(today: string): Promise<DietContextData['intake']> {
  const { rows } = await query<{
    d: string;
    kcal: string;
    p: string;
    c: string;
    f: string;
  }>(
    `SELECT to_char(ml.date, 'YYYY-MM-DD') AS d,
            round(sum(mli.quantity * f.kcal)) AS kcal, round(sum(mli.quantity * f.protein_g)) AS p,
            round(sum(mli.quantity * f.carbs_g)) AS c, round(sum(mli.quantity * f.fat_g)) AS f
       FROM public.meal_log_items mli
       JOIN public.meal_logs ml ON ml.id = mli.meal_log_id
       JOIN public.foods f ON f.id = mli.food_id
      WHERE ml.date BETWEEN $1::date - 6 AND $1::date AND ml.deleted_at IS NULL AND mli.deleted_at IS NULL
      GROUP BY ml.date ORDER BY ml.date DESC`,
    [today],
  );
  return rows.map((r) => ({
    date: r.d,
    kcal: num(r.kcal),
    proteinG: num(r.p),
    carbsG: num(r.c),
    fatG: num(r.f),
  }));
}

async function loadWeights(today: string): Promise<DietContextData['weights']> {
  const { rows } = await query<{ d: string; kg: string }>(
    `SELECT to_char(date, 'YYYY-MM-DD') AS d, weight_kg AS kg FROM public.body_metrics
      WHERE weight_kg IS NOT NULL AND date <= $1::date ORDER BY date DESC LIMIT 4`,
    [today],
  );
  return rows.map((r) => ({ date: r.d, kg: num(r.kg) }));
}

/** Everything for a question about food. A failing read throws: a diet proposal on partial data is worse than none. */
export async function loadDiet(
  today: string,
  slot: string | null = null,
): Promise<DietLoad> {
  const [goals, items, foods, health, intake, weights] = await Promise.all([
    loadGoals(),
    loadItems(),
    loadFoods(),
    loadHealthRecords(),
    loadIntake(today),
    loadWeights(today),
  ]);
  return {
    targets: { goals, items, foods, health },
    data: { goals, items, foods, intake, weights, slot },
  };
}

/** Set a goal to the proposed value, only if it still holds the value the card was made from. */
export async function applyGoalChange(p: StoredGoalProposal): Promise<void> {
  const { rowCount } = await query(
    `UPDATE public.nutrition_goals SET value = $2, source = 'coach' WHERE goal_key = $1 AND value = $3`,
    [p.goalKey, p.to, p.from],
  );
  if (!rowCount)
    throw new StaleProposal(`goal ${p.goalKey} is no longer ${p.from}`);
}

/** Swap or add one food in a usual meal, only if the meal still looks as it did. */
export async function applyMealChange(p: StoredMealProposal): Promise<void> {
  await withTransaction(async (client) => {
    const here = await client.query(
      `SELECT food_id, quantity FROM public.meal_template_items
        WHERE id = $1 AND meal_template_id = $2 AND meal_slot = $3 FOR UPDATE`,
      [p.item.itemId, p.item.templateId, p.item.slot],
    );
    if (here.rows.length === 0)
      throw new StaleProposal('the meal item is gone or moved');
    if (p.action === 'swap') await swapItem(client, p, here.rows[0]);
    else await addItem(client, p);
    await client.query(
      `UPDATE public.meal_templates SET coach_edited_at = now() WHERE id = $1`,
      [p.item.templateId],
    );
  });
}

async function swapItem(
  client: PoolClient,
  p: StoredMealProposal,
  current: { food_id: string; quantity: string },
) {
  if (
    current.food_id !== p.from?.foodId ||
    Number(current.quantity) !== p.from.quantity
  )
    throw new StaleProposal('the meal item changed');
  await client.query(
    `UPDATE public.meal_template_items SET food_id = $2, quantity = $3 WHERE id = $1`,
    [p.item.itemId, p.to.foodId, p.to.quantity],
  );
}

async function addItem(client: PoolClient, p: StoredMealProposal) {
  const dup = await client.query(
    `SELECT 1 FROM public.meal_template_items WHERE meal_template_id = $1 AND meal_slot = $2 AND food_id = $3`,
    [p.item.templateId, p.item.slot, p.to.foodId],
  );
  if (dup.rows.length > 0)
    throw new StaleProposal('that food is already in the meal');
  await client.query(
    `INSERT INTO public.meal_template_items (meal_template_id, meal_slot, item_order, food_id, quantity)
     VALUES ($1, $2, (SELECT COALESCE(max(item_order), -1) + 1 FROM public.meal_template_items WHERE meal_template_id = $1), $3, $4)`,
    [p.item.templateId, p.item.slot, p.to.foodId, p.to.quantity],
  );
}
