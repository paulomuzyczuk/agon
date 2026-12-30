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
import { formatDietContext } from '@/lib/coachContext';

// MZY-662. Fictional goals, foods, pages and health records.
const none: HealthRecords = { allergies: [], conditions: [], medications: [] };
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
    },
  ],
  foods: [
    { id: 'zz-f-egg', name: 'Egg' },
    { id: 'zz-f-pasta', name: 'Pasta' },
    { id: 'zz-f-oats', name: 'Oats' },
    { id: 'zz-f-peanut', name: 'Peanut butter' },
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
const supportingTexts = [
  excerptsSent[0]!.text,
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
      supportingTexts: [peanut.text],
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
        supportingTexts: [peanut.text, 'M2 | Training day | lunch | Pasta x 1'],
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
    expect(text).toContain('M1 | Training day | breakfast | Egg x 3');
    expect(text).toContain('Egg; Pasta; Oats; Peanut butter');
    expect(text).toContain('nothing was logged');
    expect(text).toContain('2031-06-01: 78.4 kg');
    expect(text).not.toContain('zz-allergen');
  });
});
