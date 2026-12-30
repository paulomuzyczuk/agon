import { z } from 'zod';
import {
  citedPagesSchema,
  NO_SOURCE_REASON,
  numbersReason,
  unsupportedNumbers,
  validSources,
  type ChatTurn,
  type CoachExcerpt,
} from './coach';
import {
  figuresText,
  foodLine,
  mismatchedClaim,
  scale,
  type NutrientFood,
  type Nutrients,
  type ProposalNutrients,
} from './coachNutrients';

// Diet proposals from Leonidas (MZY-662): change one nutrition goal, or swap or add a
// food in one of the usual meals. Same contract as the plan proposals (lib/coachProposal.ts):
// a proposal is only a proposal, the model names things by short refs or exact catalog
// names, every number must already be in the data, the excerpts or the question, and
// the athlete's tap is the only write. Pure functions, no DB.
//
// Extra rails for food, because a wrong number here is easy to act on and hard to notice:
//  - a goal moves by at most GOAL_STEP_MAX of its current value per proposal, and a
//    _min/_max pair never crosses;
//  - a food must be in the catalog (exact name), never invented;
//  - health records (allergies, conditions, medications) are matched by the server, not
//    the model: a proposal that touches one carries a note, and one that ADDS a food
//    named like an allergy is refused.

/** The largest relative change of one goal in a single proposal. A guard rail on size, not a target. */
export const GOAL_STEP_MAX = 0.2;

export const goalProposalSchema = z.object({
  kind: z.literal('nutrition_goal'),
  goalKey: z.string().trim().min(1).max(60),
  value: z.number().nonnegative().max(100_000),
  reason: z.string().trim().min(3).max(300),
  sources: citedPagesSchema,
});
export type GoalProposalDraft = z.infer<typeof goalProposalSchema>;

export const mealProposalSchema = z.object({
  kind: z.literal('meal_item'),
  action: z.enum(['swap', 'add']),
  /** A ref (M1, M2, ...) from the usual-meals block. Swap replaces that item; add puts a food in its meal and slot. */
  item: z.string().regex(/^M\d{1,2}$/),
  food: z.string().trim().min(1).max(80),
  quantity: z.number().positive().max(20),
  reason: z.string().trim().min(3).max(300),
  sources: citedPagesSchema,
});
export type MealProposalDraft = z.infer<typeof mealProposalSchema>;

// What the model was shown, as the server holds it.
export interface GoalTarget {
  goalKey: string;
  value: number;
  unit: string;
}
export interface MealItemTarget {
  ref: string;
  itemId: string;
  templateId: string;
  templateName: string;
  slot: string;
  foodId: string;
  foodName: string;
  quantity: number;
  /** The food's nutrients per one serving (the usual-meals block shows them for the quantity). */
  per: Nutrients;
}
/** A catalog food with its per-serving nutrients (MZY-762). */
export type CatalogFood = NutrientFood;
/** Names only, matched on the server and never sent to a model. */
export interface HealthRecords {
  allergies: string[];
  conditions: string[];
  medications: string[];
}
export interface DietTargets {
  goals: GoalTarget[];
  items: MealItemTarget[];
  foods: CatalogFood[];
  health: HealthRecords;
}

export interface StoredGoalProposal {
  kind: 'nutrition_goal';
  goalKey: string;
  unit: string;
  from: number;
  to: number;
  reason: string;
  sources: string[];
  /** Set by the server when the change touches a health record (never by the model). */
  conflict: string | null;
}
export interface StoredMealProposal {
  kind: 'meal_item';
  action: 'swap' | 'add';
  item: {
    ref: string;
    itemId: string;
    templateId: string;
    templateName: string;
    slot: string;
  };
  /** The food and quantity replaced; null for an add. */
  from: { foodId: string; foodName: string; quantity: number } | null;
  to: { foodId: string; foodName: string; quantity: number };
  /** Computed by the server from the catalog and the quantity (MZY-762); never the model's figures. Absent on older cards. */
  nutrients?: { from: Nutrients | null; to: Nutrients };
  reason: string;
  sources: string[];
  conflict: string | null;
}

export type DietVerdict<T> =
  { ok: true; proposal: T } | { ok: false; reason: string };
const reject = (reason: string): { ok: false; reason: string } => ({
  ok: false,
  reason,
});

// Diet data is sent only for a question about food, so a remote model never receives it
// otherwise. Deliberately broad: a miss costs one rephrase, a false hit costs privacy.
const DIET_WORDS =
  /\b(eat|eating|ate|diet|food|foods|meal|meals|kcal|calorie|calories|protein|carb|carbs|carbohydrate|carbohydrates|fat|fats|nutrition|nutritional|supplement|supplements|creatine|water|hydrat\w*|breakfast|lunch|dinner|snack|snacks|weight|vitamin|vitamins|zinc|macro|macros|intake|appetite|fuel|fuelling|fueling)\b/i;

export function wantsDiet(question: string, history: ChatTurn[]): boolean {
  const lastAsked =
    [...history].reverse().find((t) => t.role === 'user')?.content ?? '';
  return DIET_WORDS.test(question) || DIET_WORDS.test(lastAsked);
}

const lower = (s: string) => s.trim().toLowerCase();
const mentions = (text: string, name: string) =>
  name.trim().length >= 3 && lower(text).includes(lower(name));

/** Goals that are not water, energy or macros: supplement-like targets. */
const CORE_GOAL = /^(water|kcal|protein|carb|fat)/;
export const isSupplementGoal = (goalKey: string): boolean =>
  !CORE_GOAL.test(goalKey);

/** The records a text mentions, grouped. */
function touched(text: string, h: HealthRecords) {
  return {
    allergies: h.allergies.filter((n) => mentions(text, n)),
    conditions: h.conditions.filter((n) => mentions(text, n)),
    medications: h.medications.filter((n) => mentions(text, n)),
  };
}

/**
 * The note for a proposal that touches the athlete's health records, or null. A text that
 * names an allergy, condition or medication on record triggers it; so does any change to a
 * supplement-like goal while a medication or condition is on record.
 */
export function healthNote(
  text: string,
  h: HealthRecords,
  supplementGoal = false,
): string | null {
  const t = touched(text, h);
  const named = [
    ...t.allergies.map((n) => `allergy: ${n}`),
    ...t.conditions.map((n) => `condition: ${n}`),
    ...t.medications.map((n) => `medication: ${n}`),
  ];
  const interacts =
    supplementGoal && (h.medications.length > 0 || h.conditions.length > 0);
  if (named.length === 0 && !interacts) return null;
  const what = named.length
    ? `This touches your health records (${named.join('; ')}).`
    : 'Supplement targets can interact with the medication and conditions on your health records.';
  return `${what} This is a log and a coach, not medical advice; check with a professional before changing it.`;
}

export interface DietValidateArgs {
  targets: DietTargets;
  excerptsSent: CoachExcerpt[];
  /** Everything the model was shown plus what the athlete typed. */
  supportingTexts: string[];
}

/** The source and the numbers behind a proposal; the same rules as the plan proposals. */
function checkEvidence(
  cited: string[],
  written: string,
  a: DietValidateArgs,
): { ok: true; sources: string[] } | { ok: false; reason: string } {
  const sources = validSources(cited, a.excerptsSent);
  if (sources.length === 0) return reject(NO_SOURCE_REASON);
  const bad = unsupportedNumbers(written, a.supportingTexts);
  if (bad.length > 0) return reject(numbersReason(bad));
  return { ok: true, sources };
}

/** The other end of a _min/_max pair, when both are goals. */
function partnerOf(
  goalKey: string,
  goals: GoalTarget[],
): GoalTarget | undefined {
  const partner = goalKey.endsWith('_min')
    ? `${goalKey.slice(0, -4)}_max`
    : goalKey.endsWith('_max')
      ? `${goalKey.slice(0, -4)}_min`
      : null;
  return partner ? goals.find((g) => g.goalKey === partner) : undefined;
}

function checkGoalValue(
  draft: GoalProposalDraft,
  goal: GoalTarget,
  goals: GoalTarget[],
): string | null {
  if (draft.value === goal.value) return 'it changes nothing';
  if (goal.value <= 0)
    return `${goal.goalKey} is zero, so a relative step cannot be checked`;
  if (Math.abs(draft.value - goal.value) / goal.value > GOAL_STEP_MAX)
    return `a goal moves by at most ${Math.round(GOAL_STEP_MAX * 100)} percent in one proposal`;
  const partner = partnerOf(draft.goalKey, goals);
  if (partner && draft.goalKey.endsWith('_min') && draft.value > partner.value)
    return `${draft.goalKey} would end above ${partner.goalKey}`;
  if (partner && draft.goalKey.endsWith('_max') && draft.value < partner.value)
    return `${draft.goalKey} would end below ${partner.goalKey}`;
  return null;
}

export function validateGoalProposal(
  draft: GoalProposalDraft,
  a: DietValidateArgs,
): DietVerdict<StoredGoalProposal> {
  const goal = a.targets.goals.find((g) => g.goalKey === draft.goalKey);
  if (!goal)
    return reject(`goal ${draft.goalKey} is not in the goals it was shown`);
  const bad = checkGoalValue(draft, goal, a.targets.goals);
  if (bad) return reject(bad);
  const evidence = checkEvidence(
    draft.sources,
    `${draft.value} ${draft.reason}`,
    a,
  );
  if (!evidence.ok) return reject(evidence.reason);
  return {
    ok: true,
    proposal: {
      kind: 'nutrition_goal',
      goalKey: goal.goalKey,
      unit: goal.unit,
      from: goal.value,
      to: draft.value,
      reason: draft.reason,
      sources: evidence.sources,
      conflict: healthNote(
        `${draft.goalKey} ${draft.reason}`,
        a.targets.health,
        isSupplementGoal(goal.goalKey),
      ),
    },
  };
}

/** The catalog food a meal proposal names, or why it cannot be used. */
function pickFood(
  draft: MealProposalDraft,
  item: MealItemTarget,
  t: DietTargets,
  shown: string[],
): { ok: true; food: CatalogFood } | { ok: false; reason: string } {
  const food = t.foods.find((f) => lower(f.name) === lower(draft.food));
  if (!food) return reject(`food '${draft.food}' is not in the food catalog`);
  // A food the model was never shown (cut by the budget) has numbers nobody checked it against.
  if (!shown.some((text) => text.includes(foodLine(food))))
    return reject(`food '${draft.food}' was not in the catalog it was shown`);
  if (
    draft.action === 'swap' &&
    food.id === item.foodId &&
    draft.quantity === item.quantity
  )
    return reject('it changes nothing');
  if (
    draft.action === 'add' &&
    t.items.some(
      (i) =>
        i.templateId === item.templateId &&
        i.slot === item.slot &&
        i.foodId === food.id,
    )
  )
    return reject(`${food.name} is already in that meal`);
  if (t.health.allergies.some((n) => mentions(food.name, n)))
    return reject(`${food.name} matches an allergy on your health records`);
  return { ok: true, food };
}

/** The figures the server computes for a proposal, from the catalog and the quantity. */
function proposalNutrients(
  draft: MealProposalDraft,
  item: MealItemTarget,
  food: CatalogFood,
): ProposalNutrients {
  const swap = draft.action === 'swap';
  return {
    toPer: food.per,
    to: scale(food.per, draft.quantity),
    fromPer: swap ? item.per : null,
    from: swap ? scale(item.per, item.quantity) : null,
  };
}

export function validateMealProposal(
  draft: MealProposalDraft,
  a: DietValidateArgs,
): DietVerdict<StoredMealProposal> {
  const item = a.targets.items.find((i) => i.ref === draft.item);
  if (!item)
    return reject(`item ${draft.item} is not in the meals it was shown`);
  const picked = pickFood(draft, item, a.targets, a.supportingTexts);
  if (!picked.ok) return reject(picked.reason);
  const { food } = picked;
  const figures = proposalNutrients(draft, item, food);
  const off = mismatchedClaim(draft.reason, figures);
  if (off)
    return reject(
      `it says "${off.claim.text}", but the catalog gives ${[...new Set(off.known)].join(', ')} for that`,
    );
  const evidence = checkEvidence(
    draft.sources,
    `${draft.quantity} ${draft.reason}`,
    { ...a, supportingTexts: [...a.supportingTexts, figuresText(figures)] },
  );
  if (!evidence.ok) return reject(evidence.reason);
  return {
    ok: true,
    proposal: {
      kind: 'meal_item',
      action: draft.action,
      item: {
        ref: item.ref,
        itemId: item.itemId,
        templateId: item.templateId,
        templateName: item.templateName,
        slot: item.slot,
      },
      from:
        draft.action === 'swap'
          ? {
              foodId: item.foodId,
              foodName: item.foodName,
              quantity: item.quantity,
            }
          : null,
      to: { foodId: food.id, foodName: food.name, quantity: draft.quantity },
      nutrients: { from: figures.from, to: figures.to },
      reason: draft.reason,
      sources: evidence.sources,
      conflict: healthNote(
        `${item.foodName} ${draft.reason}`,
        a.targets.health,
      ),
    },
  };
}
