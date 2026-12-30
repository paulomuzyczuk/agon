import {
  GOAL_STEP_MAX,
  healthNote,
  validateGoalProposal,
  validateMealProposal,
  wantsDiet,
  type DietTargets,
  type HealthRecords,
  type GoalProposalDraft,
  type MealProposalDraft,
} from '@/lib/coachDiet';
import type { CoachExcerpt } from '@/lib/coach';
import { coachAnswerSchema, validateProposal } from '@/lib/coachProposal';
import { CATALOG_BLOCK_CHARS, formatDietContext } from '@/lib/coachContext';
import {
  catalogRows,
  focusSlot,
  foodLine,
  mismatchedClaim,
  type Nutrients,
} from '@/lib/coachNutrients';

// MZY-662. Fictional goals, foods, pages and health records.
const none: HealthRecords = { allergies: [], conditions: [], medications: [] };
const n = (
  kcal: number,
  proteinG: number,
  carbsG: number,
  fatG: number,
): Nutrients => ({ kcal, proteinG, carbsG, fatG });
const food = (
  id: string,
  name: string,
  servingQty: number,
  servingUnit: string,
  per: Nutrients,
) => ({ id, name, servingQty, servingUnit, per });
const targets = (health = none): DietTargets => ({
  goals: [
    { goalKey: 'zz_kcal_min', value: 2400, unit: 'kcal' },
    { goalKey: 'zz_kcal_max', value: 2800, unit: 'kcal' },
    { goalKey: 'zz_zinc_mg', value: 10, unit: 'mg' },
    { goalKey: 'zz_zero', value: 0, unit: 'g' },
  ],
  items: [
    {
      ref: 'M1',
      itemId: 'zz-i1',
      templateId: 'zz-t1',
      templateName: 'Training day',
      slot: 'breakfast',
      foodId: 'zz-f-egg',
      foodName: 'Egg',
      quantity: 3,
      per: n(90, 6, 1, 6),
    },
    {
      ref: 'M2',
      itemId: 'zz-i2',
      templateId: 'zz-t1',
      templateName: 'Training day',
      slot: 'lunch',
      foodId: 'zz-f-pasta',
      foodName: 'Pasta',
      quantity: 1,
      per: n(350, 12, 70, 2),
    },
  ],
  foods: [
    food('zz-f-egg', 'Egg', 1, 'unit', n(90, 6, 1, 6)),
    food('zz-f-pasta', 'Pasta', 100, 'g', n(350, 12, 70, 2)),
    food('zz-f-oats', 'Oats', 40, 'g', n(150, 5, 27, 3)),
    food('zz-f-peanut', 'Peanut butter', 1, 'tbsp', n(95, 4, 3, 8)),
  ],
  health,
});
const excerptsSent: CoachExcerpt[] = [
  {
    id: 'E1',
    sources: [
      {
        work: 'zz-book',
        authors: 'Zz & Yy',
        year: 2001,
        title: 'The Zz Book of Training',
        pages: ['12-14'],
      },
    ],
    text: 'Raise intake to 2500 kcal in a heavy week. Add oats at breakfast, 2 servings.',
  },
];
// What the model was shown of the catalog: one row per food (lib/coachNutrients.ts foodLine).
const catalogText = targets().foods.map(foodLine).join('\n');
const supportingTexts = [
  excerptsSent[0]!.text,
  catalogText,
  'zz_kcal_min | 2400 kcal',
  'zz_kcal_max | 2800 kcal',
  'zz_zinc_mg | 10 mg',
  'M1 | Training day | breakfast | Egg x 3',
  'M2 | Training day | lunch | Pasta x 1',
  'eat more',
];

const goal = (over: Partial<GoalProposalDraft> = {}): GoalProposalDraft => ({
  kind: 'nutrition_goal',
  goalKey: 'zz_kcal_min',
  value: 2500,
  reason: 'The sources support more energy in a heavy week.',
  sources: ['E1'],
  ...over,
});
const meal = (over: Partial<MealProposalDraft> = {}): MealProposalDraft => ({
  kind: 'meal_item',
  action: 'add',
  item: 'M1',
  food: 'Oats',
  quantity: 2,
  reason: 'The sources suggest oats at breakfast in a heavy week.',
  sources: ['E1'],
  ...over,
});
const goalV = (d: GoalProposalDraft, t = targets()) =>
  validateGoalProposal(d, { targets: t, excerptsSent, supportingTexts });
const mealV = (d: MealProposalDraft, t = targets()) =>
  validateMealProposal(d, { targets: t, excerptsSent, supportingTexts });

describe('validateGoalProposal', () => {
  it('accepts a small change to a goal it was shown, to a number that is in a source, and records before and after', () => {
    expect(goalV(goal())).toMatchObject({
      ok: true,
      proposal: {
        kind: 'nutrition_goal',
        goalKey: 'zz_kcal_min',
        unit: 'kcal',
        from: 2400,
        to: 2500,
        sources: ['Zz & Yy (2001), The Zz Book of Training, pp. 12-14'],
        conflict: null,
      },
    });
  });
  it('refuses a goal it was not shown, no change, and a goal at zero', () => {
    expect(goalV(goal({ goalKey: 'zz_other' }))).toMatchObject({ ok: false });
    expect(goalV(goal({ value: 2400 }))).toEqual({
      ok: false,
      reason: 'it changes nothing',
    });
    expect(goalV(goal({ goalKey: 'zz_zero', value: 5 }))).toMatchObject({
      ok: false,
    });
  });
  it(`refuses a step over ${GOAL_STEP_MAX * 100} percent, however well sourced`, () => {
    const t = { ...excerptsSent[0]!, text: 'Use 3200 kcal.' };
    const r = validateGoalProposal(goal({ value: 3200 }), {
      targets: targets(),
      excerptsSent: [t],
      supportingTexts: [t.text],
    });
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toContain('20 percent');
  });
  it('refuses a minimum above its maximum and a maximum below its minimum', () => {
    const wide = { ...excerptsSent[0]!, text: 'Use 2900 kcal and 2300 kcal.' };
    const a = {
      targets: targets(),
      excerptsSent: [wide],
      supportingTexts: [
        wide.text,
        'zz_kcal_min | 2400 kcal',
        'zz_kcal_max | 2800 kcal',
      ],
    };
    expect(
      validateGoalProposal(goal({ goalKey: 'zz_kcal_min', value: 2900 }), a),
    ).toMatchObject({ ok: false });
    expect(
      validateGoalProposal(goal({ goalKey: 'zz_kcal_max', value: 2300 }), a),
    ).toMatchObject({ ok: false });
  });
  it('refuses a value that is in neither the data nor the vault page, and a proposal with no sent page', () => {
    const r = goalV(goal({ value: 2450 }));
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toContain('2450');
    expect(goalV(goal({ sources: [] }))).toMatchObject({
      ok: false,
      reason: 'it names no source that was used',
    });
  });
  it('adds a note, written by the server, for a supplement target while a medication is on record', () => {
    const t = targets({ ...none, medications: ['zz-med'] });
    const text = { ...excerptsSent[0]!, text: 'Zinc up to 11 mg.' };
    const r = validateGoalProposal(
      goal({ goalKey: 'zz_zinc_mg', value: 11, reason: 'Zinc fits.' }),
      {
        targets: t,
        excerptsSent: [text],
        supportingTexts: [text.text, 'zz_zinc_mg | 10 mg'],
      },
    );
    expect(
      (r as { proposal: { conflict: string } }).proposal.conflict,
    ).toContain('check with a professional');
  });
});

describe('validateMealProposal', () => {
  it('accepts adding and swapping a catalog food, and keeps what was replaced', () => {
    expect(mealV(meal())).toMatchObject({
      ok: true,
      proposal: {
        action: 'add',
        from: null,
        to: { foodName: 'Oats', quantity: 2 },
        item: { templateName: 'Training day', slot: 'breakfast' },
      },
    });
    const swap = mealV(
      meal({ action: 'swap', item: 'M1', food: 'oats', quantity: 2 }),
    );
    expect(swap).toMatchObject({
      ok: true,
      proposal: {
        from: { foodName: 'Egg', quantity: 3 },
        to: { foodName: 'Oats' },
      },
    });
  });
  it('refuses an item it was not shown, a food not in the catalog, and a change that changes nothing', () => {
    expect(mealV(meal({ item: 'M9' }))).toMatchObject({ ok: false });
    expect(mealV(meal({ food: 'Dragon fruit' }))).toMatchObject({
      ok: false,
      reason: "food 'Dragon fruit' is not in the food catalog",
    });
    expect(mealV(meal({ action: 'swap', food: 'Egg', quantity: 3 }))).toEqual({
      ok: false,
      reason: 'it changes nothing',
    });
  });
  it('refuses to add a food that is already in that meal, and a quantity nobody gave', () => {
    expect(mealV(meal({ food: 'Egg' }))).toMatchObject({
      ok: false,
      reason: 'Egg is already in that meal',
    });
    expect(mealV(meal({ quantity: 7 }))).toMatchObject({ ok: false });
  });
  it('refuses a food that matches an allergy on record, and notes a touched condition', () => {
    const t = targets({
      allergies: ['peanut'],
      conditions: ['zz-gluten'],
      medications: [],
    });
    const peanut = {
      ...excerptsSent[0]!,
      text: 'Add peanut butter, 2 servings.',
    };
    const a = {
      targets: t,
      excerptsSent: [peanut],
      supportingTexts: [peanut.text, catalogText],
    };
    expect(
      validateMealProposal(meal({ food: 'Peanut butter' }), a),
    ).toMatchObject({
      ok: false,
      reason: 'Peanut butter matches an allergy on your health records',
    });
    const swapPasta = validateMealProposal(
      meal({
        action: 'swap',
        item: 'M2',
        food: 'Oats',
        quantity: 1,
        reason: 'Less zz-gluten at lunch.',
      }),
      {
        targets: t,
        excerptsSent: [peanut],
        supportingTexts: [
          peanut.text,
          catalogText,
          'M2 | Training day | lunch | Pasta x 1',
        ],
      },
    );
    expect(
      (swapPasta as { proposal: { conflict: string } }).proposal.conflict,
    ).toContain('condition: zz-gluten');
  });
});

describe('healthNote', () => {
  it('is empty with nothing on record or nothing touched, and names what it matched', () => {
    expect(healthNote('zinc up', none)).toBeNull();
    expect(
      healthNote('plain text', { ...none, conditions: ['asthma'] }),
    ).toBeNull();
    expect(
      healthNote('asthma and food', { ...none, conditions: ['asthma'] }),
    ).toContain('condition: asthma');
  });
});

describe('validateProposal and the answer schema', () => {
  const ctx = (diet: DietTargets | null) => ({
    sessions: [],
    conditions: { illnesses: [], injuries: [] },
    today: '2031-06-02',
    diet,
    excerptsSent,
    supportingTexts,
  });
  it('refuses a diet proposal when the question was not about food (no diet data was shown)', () => {
    expect(validateProposal(goal(), ctx(null))).toEqual({
      ok: false,
      reason: 'nutrition data was not part of this question',
    });
    expect(validateProposal(goal(), ctx(targets()))).toMatchObject({
      ok: true,
    });
    expect(validateProposal(meal(), ctx(targets()))).toMatchObject({
      ok: true,
    });
  });
  it('parses the three kinds and keeps a plan proposal without a kind; a malformed one becomes null', () => {
    const base = { answer: 'Ok.', sources: [] };
    expect(
      coachAnswerSchema.parse({ ...base, proposal: goal() }).proposal,
    ).toMatchObject({ kind: 'nutrition_goal' });
    expect(
      coachAnswerSchema.parse({ ...base, proposal: meal() }).proposal,
    ).toMatchObject({ kind: 'meal_item' });
    expect(
      coachAnswerSchema.parse({
        ...base,
        proposal: { session: 'S1', reason: 'Rest.', sources: [] },
      }).proposal,
    ).toMatchObject({ session: 'S1' });
    expect(
      coachAnswerSchema.parse({
        ...base,
        proposal: { kind: 'meal_item', action: 'remove' },
      }).proposal,
    ).toBeNull();
  });
});

describe('wantsDiet and formatDietContext', () => {
  it('is true for a question about food, or a follow-up to one, and false otherwise', () => {
    expect(wantsDiet('How much protein should I eat?', [])).toBe(true);
    expect(
      wantsDiet('and on rest days?', [
        { role: 'user', content: 'what about my breakfast' },
      ]),
    ).toBe(true);
    expect(wantsDiet('Should I move my long run?', [])).toBe(false);
  });
  it('lists goals, meals with refs, the catalog and intake, says so when nothing was logged, and holds no health record', () => {
    const t = targets({
      allergies: ['zz-allergen'],
      conditions: [],
      medications: [],
    });
    const blocks = formatDietContext({
      goals: t.goals,
      items: t.items,
      foods: t.foods,
      intake: [],
      weights: [{ date: '2031-06-01', kg: 78.4 }],
    });
    const text = blocks.map((b) => `${b.title}\n${b.text}`).join('\n');
    expect(text).toContain('zz_kcal_min | 2400 kcal');
    expect(text).toContain(
      'M1 | Training day | breakfast | Egg x 3 | 270 kcal, protein 18 g, carbs 3 g, fat 18 g',
    );
    expect(text).toContain('Egg | 1 unit | 90 | 6 | 1 | 6');
    expect(text).toContain('Peanut butter | 1 tbsp | 95 | 4 | 3 | 8');
    expect(text).toContain('nothing was logged');
    expect(text).toContain('2031-06-01: 78.4 kg');
    expect(text).not.toContain('zz-allergen');
  });
});

describe('the catalog block (MZY-762)', () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      food(
        `zz-f-${i}`,
        `zz Food ${String(i).padStart(2, '0')}`,
        100,
        'g',
        n(100 + i, 5, 10, 2),
      ),
    );
  const block = (
    foods: ReturnType<typeof many>,
    slot: string | null,
    items = targets().items,
  ) =>
    formatDietContext({
      goals: [],
      items,
      foods,
      intake: [],
      weights: [],
      slot,
    }).find((b) => b.title.startsWith('food catalog'))!;

  it('gives one row per food: name | serving | kcal | protein | carbs | fat, rounded to one decimal', () => {
    const b = block(
      [food('x', 'zz Rice', 150, 'g cooked', n(195.04, 4.26, 42.449, 0.3))],
      null,
    );
    expect(b.text).toContain('zz Rice | 150 g cooked | 195 | 4.3 | 42.4 | 0.3');
    expect(b.text.split('\n')[0]).toContain(
      'name | serving | kcal | protein g',
    );
  });
  it('stays inside its room, whole rows only, and says that foods were left out', () => {
    const b = block(many(80), null);
    expect(b.text.length).toBeLessThanOrEqual(CATALOG_BLOCK_CHARS);
    const rows = b.text.split('\n').filter((l) => l.startsWith('zz Food'));
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.length).toBeLessThan(80);
    for (const r of rows) expect(r.split(' | ')).toHaveLength(6);
    expect(b.text).toContain('more foods exist but are not shown');
    expect(b.text).not.toContain('not shown'.repeat(2));
  });
  it('shows everything, with no truncation note, when it fits', () => {
    const b = block(many(5), null);
    expect(b.text).not.toContain('not shown');
  });
  it('drops in a fixed order: foods in a usual meal of the question slot, then foods in any usual meal, then the rest, each by name', () => {
    const foods = many(80);
    const items = targets().items.map((i) => ({
      ...i,
      foodId: 'zz-f-70',
      slot: 'lunch',
    }));
    items[0] = { ...items[0]!, foodId: 'zz-f-75', slot: 'breakfast' };
    const used = [
      { foodId: 'zz-f-75', slot: 'breakfast' },
      { foodId: 'zz-f-70', slot: 'lunch' },
    ];
    const { shown } = catalogRows(foods, used, 'breakfast', 600);
    expect(shown.map((f) => f.id).slice(0, 3)).toEqual([
      'zz-f-75',
      'zz-f-70',
      'zz-f-0',
    ]);
    const noSlot = catalogRows(foods, used, null, 600).shown.map((f) => f.id);
    expect(noSlot.slice(0, 3)).toEqual(['zz-f-70', 'zz-f-75', 'zz-f-0']);
    // Same input, same output.
    expect(catalogRows(foods, used, 'breakfast', 600).lines).toEqual(
      catalogRows([...foods].reverse(), used, 'breakfast', 600).lines,
    );
    expect(block(foods, 'breakfast', items).text).toContain('zz Food 75 |');
  });
  it('reads the meal slot from the question or the one before it', () => {
    expect(focusSlot('Swap my breakfast item', [])).toBe('breakfast');
    expect(
      focusSlot('and for that?', [
        { role: 'user', content: 'what about dinner' },
      ]),
    ).toBe('dinner');
    expect(focusSlot('how much protein', [])).toBeNull();
  });
});

describe('nutrient numbers in a meal proposal (MZY-762)', () => {
  // Egg x 3: 270 kcal, 18 g protein. Oats x 2: 300 kcal, 10 g protein. A swap changes protein by 8 g.
  const swap = (reason: string, over: Partial<MealProposalDraft> = {}) =>
    mealV(
      meal({
        action: 'swap',
        item: 'M1',
        food: 'Oats',
        quantity: 2,
        reason,
        ...over,
      }),
    );

  it('stores the figures the server computed from the catalog and the quantity', () => {
    expect(swap('Oats keep the day on the plan.')).toMatchObject({
      ok: true,
      proposal: {
        nutrients: { from: n(270, 18, 3, 18), to: n(300, 10, 54, 6) },
      },
    });
  });
  it('accepts a reason that quotes the catalog values, per serving, in total, or as the difference', () => {
    expect(
      swap('Oats give 10 g protein for 2 servings, against 18 g protein now.')
        .ok,
    ).toBe(true);
    expect(swap('Oats have 5 g protein per serving.').ok).toBe(true);
    expect(swap('That is 8 g less protein than three eggs.').ok).toBe(true);
    expect(swap('Roughly 300 kcal.').ok).toBe(true);
  });
  it('refuses a swap whose stated protein is not the catalog value, even when the number is somewhere in the data', () => {
    // 12 is in the data (pasta protein) but it is not the protein of oats or eggs.
    const bad = swap('Oats match the protein: 12 g protein either way.');
    expect(bad).toMatchObject({ ok: false });
    expect((bad as { reason: string }).reason).toContain('12 g protein');
    expect(swap('Oats have protein of 40 g.').ok).toBe(false);
    expect(swap('Oats add 25 g more protein.').ok).toBe(false);
  });
  it('checks kcal, carbs and fat the same way, in either word order', () => {
    expect(swap('Oats carry 500 kcal.').ok).toBe(false);
    expect(swap('Oats: fat 20 g.').ok).toBe(false);
    expect(swap('Oats have carbs of 54 g.').ok).toBe(true);
  });
  it('still refuses a number that is neither in the data nor computed by the server', () => {
    expect(swap('Oats are a good choice for 99 days.').ok).toBe(false);
  });
  it('refuses a food that was not shown to the model', () => {
    const a = {
      targets: targets(),
      excerptsSent,
      supportingTexts: supportingTexts.filter((t) => t !== catalogText),
    };
    expect(validateMealProposal(meal(), a)).toMatchObject({
      ok: false,
      reason: "food 'Oats' was not in the catalog it was shown",
    });
  });
  it('mismatchedClaim leaves a reason with no nutrient figure alone', () => {
    const f = {
      toPer: n(150, 5, 27, 3),
      to: n(300, 10, 54, 6),
      fromPer: null,
      from: null,
    };
    expect(mismatchedClaim('Good for the protein, 2 servings.', f)).toBeNull();
    expect(mismatchedClaim('10 g of protein', f)).toBeNull();
    expect(mismatchedClaim('11 g of protein', f)).not.toBeNull();
  });
});
