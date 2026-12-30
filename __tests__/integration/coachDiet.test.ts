import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { askLeonidas, type CoachDeps } from '@/services/coach';
import { decideProposal } from '@/services/coachProposals';
import { FakeCompletionClient } from '@/services/llm';
import { upsertFood } from '@/services/foods';
import { upsertMealTemplate } from '@/services/mealTemplates';
import { upsertNutritionGoal } from '@/services/nutritionGoals';
import type { ModelProbes } from '@/services/coachModels';
import type { ProposalDraft } from '@/lib/coachProposal';

// Integration lane (agon_test). MZY-662: diet proposals from Leonidas. Fake model, no
// network. Everything fictional and prefixed zz so it cannot touch real rows.

const TODAY = '2099-01-04';
const LOCAL = 'ollama/zz-local';
const probes: ModelProbes = {
  ollamaModels: async () => ['zz-local'],
  claudeUnavailableReason: async () => null,
};
const page = {
  page: 'zz/fuel',
  text: 'Raise energy to 2500 kcal in a heavy week. Add oats at breakfast, 2 servings. Zinc to 11 mg is fine.',
  sources: [
    {
      work: 'zz-book',
      authors: 'Zz & Yy',
      year: 2001,
      title: 'The Zz Book of Training',
      pages: ['12-14'],
    },
  ],
};
const TEMPLATE = 'zz-coach Training day';
const FOOD = {
  servingQty: 1,
  servingUnit: 'unit',
  carbsG: 10,
  proteinG: 5,
  fatG: 2,
  kcal: 90,
};

const ref = (input: string, slot: string): string => {
  const m = new RegExp(`(M\\d+) \\| ${TEMPLATE} \\| ${slot} \\|`).exec(input);
  if (!m) throw new Error(`no ${slot} item of ${TEMPLATE} in the model input`);
  return m[1]!;
};

type Make = (input: string) => ProposalDraft | null;
function deps(
  make: Make,
  calls: string[] = [],
): CoachDeps & { inputs: string[] } {
  const inputs: string[] = [];
  const client = new FakeCompletionClient((r) => {
    inputs.push(r.input);
    return {
      answer: 'A suggestion. Nothing changes until you tap Apply.',
      sources: ['E1'],
      proposal: make(r.input),
    };
  });
  return {
    env: { AGON_COACH_MODELS: LOCAL },
    probes,
    loaders: { vault: async () => [page] },
    clientFor: (e) => (calls.push(e.id), client),
    inputs,
  };
}

const goalDraft =
  (over: Record<string, unknown> = {}): Make =>
  () =>
    ({
      kind: 'nutrition_goal',
      goalKey: 'zz_coach_kcal_min',
      value: 2500,
      reason: 'The sources support more energy in a heavy week.',
      sources: ['E1'],
      ...over,
    }) as ProposalDraft;
const mealDraft =
  (over: Record<string, unknown> = {}): Make =>
  (input) =>
    ({
      kind: 'meal_item',
      action: 'add',
      item: ref(input, 'breakfast'),
      food: 'zz Oats',
      quantity: 2,
      reason: 'The sources suggest oats at breakfast.',
      sources: ['E1'],
      ...over,
    }) as ProposalDraft;

const FOOD_Q = 'zz-How much should I eat this heavy week?';
async function ask(make: Make, question = FOOD_Q) {
  const d = deps(make);
  const r = await askLeonidas({ question, modelId: LOCAL, date: TODAY }, d);
  return { d, reply: r.messages.find((m) => m.role === 'assistant')! };
}

const goalValue = async (key = 'zz_coach_kcal_min') =>
  (
    await query<{ value: string; source: string }>(
      `SELECT value, source FROM public.nutrition_goals WHERE goal_key = $1`,
      [key],
    )
  ).rows[0]!;
const items = async () =>
  (
    await query<{ food: string; quantity: string; slot: string }>(
      `SELECT f.name AS food, mti.quantity, mti.meal_slot AS slot FROM public.meal_template_items mti
         JOIN public.meal_templates mt ON mt.id = mti.meal_template_id JOIN public.foods f ON f.id = mti.food_id
        WHERE mt.name = $1 ORDER BY mti.item_order`,
      [TEMPLATE],
    )
  ).rows;

const wipe = async () => {
  await query(`DELETE FROM public.coach_threads WHERE title LIKE 'zz-%'`);
  await query(`DELETE FROM public.meal_templates WHERE name LIKE 'zz-coach%'`);
  await query(`DELETE FROM public.foods WHERE name LIKE 'zz%'`);
  await query(
    `DELETE FROM public.nutrition_goals WHERE goal_key LIKE 'zz_coach%'`,
  );
  await query(`DELETE FROM public.health_conditions WHERE name LIKE 'zz-%'`);
  await query(`DELETE FROM public.medications WHERE name LIKE 'zz-%'`);
};
beforeAll(async () => {
  loadEnv();
  await wipe();
});
beforeEach(async () => {
  await wipe();
  for (const name of ['zz Egg', 'zz Oats', 'zz-peanut butter'])
    await upsertFood({ name, ...FOOD });
  await upsertMealTemplate({
    name: TEMPLATE,
    items: [
      { mealSlot: 'breakfast', food: 'zz Egg', quantity: 3 },
      { mealSlot: 'lunch', food: 'zz Egg', quantity: 1 },
    ],
  });
  await upsertNutritionGoal({
    goalKey: 'zz_coach_kcal_min',
    value: 2400,
    unit: 'kcal',
  });
  await upsertNutritionGoal({
    goalKey: 'zz_coach_kcal_max',
    value: 2800,
    unit: 'kcal',
  });
  await upsertNutritionGoal({
    goalKey: 'zz_coach_zinc_mg',
    value: 10,
    unit: 'mg',
    notes: 'zz-private goal note',
  });
});
afterAll(async () => {
  await wipe();
  await closeReadPool();
  await closeDbPool();
});

describe('what the model is shown', () => {
  it('gets goals, usual meals with refs and the catalog for a question about food, and no notes or health records', async () => {
    await query(
      `INSERT INTO public.health_conditions (condition_type, name, notes) VALUES ('allergy', 'zz-allergen', 'zz-private note')`,
    );
    const { d } = await ask(() => null);
    const input = d.inputs[0]!;
    expect(input).toContain('zz_coach_kcal_min | 2400 kcal');
    expect(input).toMatch(
      new RegExp(`M\\d+ \\| ${TEMPLATE} \\| breakfast \\| zz Egg x 3`),
    );
    expect(input).toContain('zz Oats');
    expect(input).not.toContain('zz-private');
    expect(input).not.toContain('zz-allergen');
  });

  it('sees the nutrients of the catalog foods (per serving) and of each usual meal item (for its quantity), and no more than the budget', async () => {
    const { d } = await ask(
      () => null,
      'zz-Which breakfast food has the most protein?',
    );
    const input = d.inputs[0]!;
    expect(input).toContain('zz Oats | 1 unit | 90 | 5 | 10 | 2');
    expect(input).toMatch(
      new RegExp(
        `M\\d+ \\| ${TEMPLATE} \\| breakfast \\| zz Egg x 3 \\| 270 kcal, protein 15 g, carbs 30 g, fat 6 g`,
      ),
    );
    expect(input.length).toBeLessThanOrEqual(7000);
  });

  it('gets no nutrition data for another question, and a diet proposal it makes anyway is dropped', async () => {
    const { d, reply } = await ask(
      goalDraft(),
      'zz-Should I move my long run?',
    );
    expect(d.inputs[0]).not.toContain('nutrition goals');
    expect(reply.proposal).toBeNull();
    expect(reply.content).toContain(
      'No suggestion attached: nutrition data was not part of this question',
    );
  });
});

describe('a goal proposal', () => {
  it("is pending and changes nothing; Apply sets the value and marks it as the coach's", async () => {
    const { reply } = await ask(goalDraft());
    expect(reply.proposal).toMatchObject({
      status: 'pending',
      proposal: {
        kind: 'nutrition_goal',
        from: 2400,
        to: 2500,
        conflict: null,
      },
    });
    expect(await goalValue()).toMatchObject({
      value: '2400.000',
      source: 'seed',
    });
    await decideProposal(reply.proposal!.id, 'apply');
    expect(await goalValue()).toMatchObject({
      value: '2500.000',
      source: 'coach',
    });
  });

  it('is replay-safe: two taps at once write once, and a late retry does not undo a later hand edit', async () => {
    const { reply } = await ask(goalDraft());
    const id = reply.proposal!.id;
    const both = await Promise.all([
      decideProposal(id, 'apply'),
      decideProposal(id, 'apply'),
    ]);
    expect(both.map((b) => b.status)).toEqual(['applied', 'applied']);
    await query(
      `UPDATE public.nutrition_goals SET value = 2450 WHERE goal_key = 'zz_coach_kcal_min'`,
    );
    expect((await decideProposal(id, 'apply')).status).toBe('applied');
    expect(Number((await goalValue()).value)).toBe(2450);
  });

  it('goes stale, writing nothing, when the goal changed after the card was made', async () => {
    const { reply } = await ask(goalDraft());
    await query(
      `UPDATE public.nutrition_goals SET value = 2450 WHERE goal_key = 'zz_coach_kcal_min'`,
    );
    await expect(
      decideProposal(reply.proposal!.id, 'apply'),
    ).rejects.toMatchObject({ status: 409 });
    expect(Number((await goalValue()).value)).toBe(2450);
    const { rows } = await query<{ status: string }>(
      `SELECT status FROM public.coach_proposals WHERE id = $1`,
      [reply.proposal!.id],
    );
    expect(rows[0]!.status).toBe('stale');
  });

  it('is not undone by a re-seed of the goals file, while untouched goals still re-seed', async () => {
    const { reply } = await ask(goalDraft());
    await decideProposal(reply.proposal!.id, 'apply');
    expect(
      await upsertNutritionGoal({
        goalKey: 'zz_coach_kcal_min',
        value: 2400,
        unit: 'kcal',
      }),
    ).toBe(false);
    expect(Number((await goalValue()).value)).toBe(2500);
    expect(
      await upsertNutritionGoal({
        goalKey: 'zz_coach_kcal_max',
        value: 2900,
        unit: 'kcal',
      }),
    ).toBe(true);
    expect(Number((await goalValue('zz_coach_kcal_max')).value)).toBe(2900);
  });

  it('is refused when it moves the goal by more than the step, or to a number nobody gave', async () => {
    const big = await ask(goalDraft({ value: 3200 }));
    expect(big.reply.proposal).toBeNull();
    expect(big.reply.content).toContain('No suggestion attached');
    const invented = await ask(goalDraft({ value: 2450 }));
    expect(invented.reply.proposal).toBeNull();
  });

  it('carries a note, written by the server, for a supplement target while a medication is on record', async () => {
    await query(
      `INSERT INTO public.medications (name, kind) VALUES ('zz-med', 'medication')`,
    );
    const { reply } = await ask(
      goalDraft({
        goalKey: 'zz_coach_zinc_mg',
        value: 11,
        reason: 'Zinc to 11 mg is fine.',
      }),
    );
    expect(reply.proposal?.proposal.conflict).toContain(
      'check with a professional',
    );
  });
});

describe('a meal proposal', () => {
  it('adds a food to the meal: pending first, one new item after Apply (even twice), and the template is marked', async () => {
    const { reply } = await ask(mealDraft());
    expect(reply.proposal).toMatchObject({
      status: 'pending',
      proposal: {
        kind: 'meal_item',
        action: 'add',
        to: { foodName: 'zz Oats', quantity: 2 },
      },
    });
    expect(await items()).toHaveLength(2);
    const id = reply.proposal!.id;
    await Promise.all([
      decideProposal(id, 'apply'),
      decideProposal(id, 'apply'),
    ]);
    await decideProposal(id, 'apply');
    expect(await items()).toEqual([
      { food: 'zz Egg', quantity: '3.000', slot: 'breakfast' },
      { food: 'zz Egg', quantity: '1.000', slot: 'lunch' },
      { food: 'zz Oats', quantity: '2.000', slot: 'breakfast' },
    ]);
    const { rows } = await query<{ coach_edited_at: string | null }>(
      `SELECT coach_edited_at FROM public.meal_templates WHERE name = $1`,
      [TEMPLATE],
    );
    expect(rows[0]!.coach_edited_at).not.toBeNull();
  });

  it('swaps a food, and is not undone by a re-seed of the template', async () => {
    const { reply } = await ask(mealDraft({ action: 'swap', quantity: 2 }));
    await decideProposal(reply.proposal!.id, 'apply');
    expect((await items())[0]).toEqual({
      food: 'zz Oats',
      quantity: '2.000',
      slot: 'breakfast',
    });
    const kept = await upsertMealTemplate({
      name: TEMPLATE,
      items: [{ mealSlot: 'breakfast', food: 'zz Egg', quantity: 3 }],
    });
    expect(kept).toBe(false);
    expect((await items())[0]!.food).toBe('zz Oats');
  });

  it('is stored pending with server-computed nutrients and changes nothing until Apply; Apply twice writes once', async () => {
    const { reply } = await ask(
      mealDraft({
        action: 'swap',
        quantity: 3,
        reason: 'Oats have 5 g protein per serving, 15 g protein for 3.',
      }),
      'zz-Swap my breakfast for something with similar protein',
    );
    expect(reply.proposal).toMatchObject({
      status: 'pending',
      proposal: {
        nutrients: {
          from: { kcal: 270, proteinG: 15, carbsG: 30, fatG: 6 },
          to: { kcal: 270, proteinG: 15, carbsG: 30, fatG: 6 },
        },
      },
    });
    expect((await items())[0]).toEqual({
      food: 'zz Egg',
      quantity: '3.000',
      slot: 'breakfast',
    });
    const id = reply.proposal!.id;
    await Promise.all([
      decideProposal(id, 'apply'),
      decideProposal(id, 'apply'),
    ]);
    expect(await items()).toEqual([
      { food: 'zz Oats', quantity: '3.000', slot: 'breakfast' },
      { food: 'zz Egg', quantity: '1.000', slot: 'lunch' },
    ]);
  });

  it('is refused when its reason states a protein figure the catalog does not give, and nothing is stored', async () => {
    const { reply } = await ask(
      mealDraft({
        action: 'swap',
        quantity: 3,
        reason: 'Oats have 12 g protein per serving.',
      }),
    );
    expect(reply.proposal).toBeNull();
    expect(reply.content).toContain('but the catalog gives');
    expect(await items()).toHaveLength(2);
  });

  it('goes stale, writing nothing, when the meal item was changed after the card was made', async () => {
    const { reply } = await ask(mealDraft({ action: 'swap', quantity: 2 }));
    await query(
      `UPDATE public.meal_template_items SET quantity = 4 WHERE meal_slot = 'breakfast' AND meal_template_id = (SELECT id FROM public.meal_templates WHERE name = $1)`,
      [TEMPLATE],
    );
    await expect(
      decideProposal(reply.proposal!.id, 'apply'),
    ).rejects.toMatchObject({ status: 409 });
    expect((await items())[0]).toEqual({
      food: 'zz Egg',
      quantity: '4.000',
      slot: 'breakfast',
    });
  });

  it('refuses a food outside the catalog and a food named like an allergy on record', async () => {
    const unknown = await ask(mealDraft({ food: 'zz Dragon fruit' }));
    expect(unknown.reply.content).toContain(
      "food 'zz Dragon fruit' is not in the food catalog",
    );
    await query(
      `INSERT INTO public.health_conditions (condition_type, name) VALUES ('allergy', 'zz-peanut')`,
    );
    const allergen = await ask(mealDraft({ food: 'zz-peanut butter' }));
    expect(allergen.reply.proposal).toBeNull();
    expect(allergen.reply.content).toContain(
      'matches an allergy on your health records',
    );
    expect(await items()).toHaveLength(2);
  });

  it('is discarded by Not now without a write', async () => {
    const { reply } = await ask(mealDraft());
    expect((await decideProposal(reply.proposal!.id, 'dismiss')).status).toBe(
      'dismissed',
    );
    expect(await items()).toHaveLength(2);
  });
});

describe('the table markers', () => {
  it('are columns with defaults: a new goal is a seed goal, a new template is not coach-edited', async () => {
    expect((await goalValue('zz_coach_zinc_mg')).source).toBe('seed');
    const { rows } = await query<{ coach_edited_at: string | null }>(
      `SELECT coach_edited_at FROM public.meal_templates WHERE name = $1`,
      [TEMPLATE],
    );
    expect(rows[0]!.coach_edited_at).toBeNull();
  });
});
