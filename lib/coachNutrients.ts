import type { ChatTurn } from './coach';

// Nutrient values for Leonidas (MZY-762): what the model is shown about foods, and the server-side
// check of the numbers a meal proposal states. Pure functions, no DB.
//
// Why: with food names only the model could not compare two foods, so it could not propose a
// swap matched on protein. The values are the catalog's own per-serving columns (product data) and
// the totals for the quantity in a usual meal. The server computes every figure; a number the
// model quotes about a nutrient must equal one of them (within rounding) or the proposal is dropped.

export interface Nutrients {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface NutrientFood {
  id: string;
  name: string;
  servingQty: number;
  servingUnit: string;
  /** Per one serving. */
  per: Nutrients;
}

/** One decimal, the precision shown to the model and the tolerance unit of the check. */
export const round1 = (n: number): number => Math.round(n * 10) / 10;

export const scale = (n: Nutrients, q: number): Nutrients => ({
  kcal: round1(n.kcal * q),
  proteinG: round1(n.proteinG * q),
  carbsG: round1(n.carbsG * q),
  fatG: round1(n.fatG * q),
});

/** "kcal, protein g, carbs g, fat g" as a short phrase, used in the usual-meals block. */
export const nutrientText = (n: Nutrients): string =>
  `${round1(n.kcal)} kcal, protein ${round1(n.proteinG)} g, carbs ${round1(n.carbsG)} g, fat ${round1(n.fatG)} g`;

const SERVING_UNIT_MAX = 20;

/** One catalog row: name | serving | kcal | protein g | carbs g | fat g, all per serving. */
export function foodLine(f: NutrientFood): string {
  const unit = f.servingUnit
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SERVING_UNIT_MAX);
  const { kcal, proteinG, carbsG, fatG } = f.per;
  return `${f.name} | ${round1(f.servingQty)} ${unit} | ${round1(kcal)} | ${round1(proteinG)} | ${round1(carbsG)} | ${round1(fatG)}`;
}

export const CATALOG_COLUMNS =
  'Columns: name | serving | kcal | protein g | carbs g | fat g (all per one serving)';
export const CATALOG_TRUNCATED =
  '(more foods exist but are not shown; name only a food listed here)';

/** The meal slots a question can be about; the same words as the meal_slot column. */
const SLOT_WORDS: [RegExp, string][] = [
  [/\bbreakfast\b/i, 'breakfast'],
  [/\blunch\b/i, 'lunch'],
  [/\bdinner\b/i, 'dinner'],
  [/\bsnacks?\b/i, 'snack'],
  [/\bpost[- ]?(?:workout|training|run|ride)\b/i, 'post_workout'],
];

/** The meal slot this question is about, from the question or the one before it; null when none. */
export function focusSlot(
  question: string,
  history: ChatTurn[],
): string | null {
  const lastAsked =
    [...history].reverse().find((t) => t.role === 'user')?.content ?? '';
  for (const text of [question, lastAsked])
    for (const [re, slot] of SLOT_WORDS) if (re.test(text)) return slot;
  return null;
}

/**
 * The catalog rows that fit `maxChars`, whole rows only. When the catalog is too big the rows
 * are ranked and the LAST ones are left out:
 *   1. foods already in a usual meal of the question's slot (the athlete's real options there),
 *   2. foods in any usual meal,
 *   3. the rest;
 * each group by name, so the choice is deterministic. The order shown is that ranking, so any
 * later clip of the block also removes the lowest-ranked rows first.
 */
export function catalogRows(
  foods: NutrientFood[],
  usedBy: { foodId: string; slot: string }[],
  slot: string | null,
  maxChars: number,
): { lines: string[]; shown: NutrientFood[]; truncated: boolean } {
  const inSlot = new Set(
    usedBy.filter((u) => slot !== null && u.slot === slot).map((u) => u.foodId),
  );
  const inAny = new Set(usedBy.map((u) => u.foodId));
  const tier = (f: NutrientFood) =>
    inSlot.has(f.id) ? 0 : inAny.has(f.id) ? 1 : 2;
  const ranked = [...foods].sort(
    (a, b) =>
      tier(a) - tier(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  const lines: string[] = [];
  const shown: NutrientFood[] = [];
  let used = CATALOG_COLUMNS.length + CATALOG_TRUNCATED.length + 2;
  for (const f of ranked) {
    const line = foodLine(f);
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    shown.push(f);
    used += line.length + 1;
  }
  return { lines, shown, truncated: shown.length < foods.length };
}

// What a proposal's reason may say about a nutrient.
type Key = keyof Nutrients;
const TERMS: Record<string, Key> = {
  protein: 'proteinG',
  carb: 'carbsG',
  carbs: 'carbsG',
  carbohydrate: 'carbsG',
  carbohydrates: 'carbsG',
  fat: 'fatG',
  fats: 'fatG',
  kcal: 'kcal',
  calorie: 'kcal',
  calories: 'kcal',
};
const TERM = '(protein|carbs?|carbohydrates?|fats?|kcal|calories?)';
const NUM = '(\\d+(?:[.,]\\d+)?)';
// "12 g protein", "12 more grams of protein", "90 kcal"  /  "protein 12 g", "protein: 12", "protein of 12"
const NUMBER_FIRST = new RegExp(
  `${NUM}\\s*(?:g|grams?|kcal)?\\s+(?:(?:of|more|extra|less|additional|fewer)\\s+)*${TERM}\\b`,
  'gi',
);
const TERM_FIRST = new RegExp(
  `\\b${TERM}\\b\\s*[:=]?\\s*(?:(?:of|is|at|about|around)\\s+)?${NUM}`,
  'gi',
);

export interface NutrientClaim {
  key: Key;
  value: number;
  text: string;
}

/** Every "<number> <nutrient>" the text states, in either order. */
export function nutrientClaims(text: string): NutrientClaim[] {
  const out: NutrientClaim[] = [];
  for (const m of text.matchAll(NUMBER_FIRST))
    out.push({
      key: TERMS[m[2]!.toLowerCase()]!,
      value: Number(m[1]!.replace(',', '.')),
      text: m[0],
    });
  for (const m of text.matchAll(TERM_FIRST))
    out.push({
      key: TERMS[m[1]!.toLowerCase()]!,
      value: Number(m[2]!.replace(',', '.')),
      text: m[0],
    });
  return out;
}

/** A model's rounded figure may differ from ours by this much (we hold one decimal). */
export const NUTRIENT_TOLERANCE = 0.55;

export interface ProposalNutrients {
  /** Per serving and total for the quantity, of the food the proposal puts in. */
  toPer: Nutrients;
  to: Nutrients;
  /** The item it replaces (swap only). */
  fromPer: Nutrients | null;
  from: Nutrients | null;
}

/** The figures the server stands behind for a proposal: both foods per serving and in total, and the difference. */
function allowedFigures(n: ProposalNutrients, key: Key): number[] {
  const v = [n.toPer[key], n.to[key]];
  if (n.fromPer && n.from)
    v.push(
      n.fromPer[key],
      n.from[key],
      round1(Math.abs(n.to[key] - n.from[key])),
    );
  return v;
}

/** The first nutrient figure in `text` that is not one of the server's, within rounding; null when all match. */
export function mismatchedClaim(
  text: string,
  n: ProposalNutrients,
): { claim: NutrientClaim; known: number[] } | null {
  for (const claim of nutrientClaims(text)) {
    const known = allowedFigures(n, claim.key);
    if (!known.some((k) => Math.abs(k - claim.value) <= NUTRIENT_TOLERANCE))
      return { claim, known };
  }
  return null;
}

/** The server's figures as plain text, so a number it computed counts as "in the data" for the number guard. */
export function figuresText(n: ProposalNutrients): string {
  const lines = [n.toPer, n.to, n.fromPer, n.from]
    .filter((x): x is Nutrients => x !== null)
    .map(nutrientText);
  if (n.from)
    lines.push(
      nutrientText({
        kcal: Math.abs(n.to.kcal - n.from.kcal),
        proteinG: Math.abs(n.to.proteinG - n.from.proteinG),
        carbsG: Math.abs(n.to.carbsG - n.from.carbsG),
        fatG: Math.abs(n.to.fatG - n.from.fatG),
      }),
    );
  return lines.join('\n');
}
