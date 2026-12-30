import {
  formatCoachContext,
  sessionLine,
  type CoachContextData,
} from '@/lib/coachContext';
import {
  buildCoachInput,
  COACH_DATA_BUDGET_DIET_CHARS,
  COACH_PROMPT_BUDGET_CHARS,
  MAX_COACH_QUESTION_CHARS,
} from '@/lib/coach';

// MZY-663: what Leonidas is told about the athlete. Fictional values.
const base: CoachContextData = {
  today: '2031-06-02',
  sessions: [
    {
      ref: 'S1',
      plannedSessionId: 'zz-p1',
      date: '2031-06-03',
      kind: 'run',
      description: 'Easy run',
      targetDistanceKm: 10,
    },
    {
      ref: 'S2',
      plannedSessionId: 'zz-p2',
      date: '2031-06-05',
      kind: 'lift',
      description: 'Lower body',
      targetDistanceKm: null,
    },
  ],
  trainingLines: '2031-05-05 → 2031-06-02: 9 runs (84 km)',
  readiness: {
    version: 'v0',
    score: 58,
    band: 'fair',
    components: [
      {
        key: 'hrv',
        label: 'HRV',
        value: 41.4,
        baseline: 52.2,
        z: -1,
        weight: 0.35,
      },
    ],
    missing: [],
  },
  sleep: [{ date: '2031-06-02', minutes: 402 }],
  conditions: {
    illnesses: [
      {
        kind: 'stomach_bug',
        status: 'improving',
        onsetDate: '2031-05-30',
        severity: 3,
      },
    ],
    injuries: [],
  },
};

describe('formatCoachContext', () => {
  it('lists the sessions with refs, the open conditions, recovery and the training done', () => {
    const text = formatCoachContext(base)
      .map((b) => `${b.title}\n${b.text}`)
      .join('\n');
    expect(text).toContain('S1 | Tue 2031-06-03 | run | Easy run | 10 km');
    expect(text).toContain(
      'S2 | Thu 2031-06-05 | lift | Lower body | no distance target',
    );
    expect(text).toContain(
      'stomach bug since 2031-05-30 (improving, severity 3)',
    );
    expect(text).toContain(
      'readiness v0 (provisional, not evidence-based): 58 of 100, fair',
    );
    expect(text).toContain('HRV: 41 now, usual 52');
    expect(text).toContain('sleep 2031-06-02: 402 minutes');
    expect(text).toContain('9 runs (84 km)');
  });

  it('says "none open" for no conditions and sends no plan block when the plan could not be read', () => {
    const blocks = formatCoachContext({
      ...base,
      sessions: null,
      conditions: { illnesses: [], injuries: [] },
    });
    expect(blocks.some((b) => b.title.startsWith('training plan'))).toBe(false);
    expect(blocks.find((b) => b.title.startsWith('illness'))?.text).toBe(
      'none open',
    );
  });

  it('never carries free text: the structured shapes have no field for notes, symptoms or details', () => {
    const keys = JSON.stringify(Object.keys(base.conditions.illnesses[0]!));
    expect(keys).not.toMatch(/notes|symptoms|description/);
    expect(sessionLine(base.sessions![0]!)).not.toMatch(/detail/);
  });
});

describe('buildCoachInput with data blocks', () => {
  const blocks = formatCoachContext(base);
  it('puts the data before the notes and the question, labelled as data, with today', () => {
    const { text, dataSent } = buildCoachInput({
      question: 'How is my week?',
      history: [],
      excerpts: [],
      blocks,
      today: base.today,
    });
    expect(text.indexOf("THE ATHLETE'S DATA")).toBeLessThan(
      text.indexOf('SOURCES ('),
    );
    expect(text.indexOf('SOURCES (')).toBeLessThan(text.indexOf('QUESTION'));
    expect(text).toContain("Today is 2031-06-02 (athlete's local date).");
    expect(dataSent.join(' ')).toContain('S1 | Tue 2031-06-03');
  });

  it('keeps the data inside its own cap and still sends the question', () => {
    const big = [
      { title: 'training plan', text: 'x'.repeat(5000) },
      { title: 'recovery', text: 'y'.repeat(5000) },
    ];
    const { text, dataSent } = buildCoachInput({
      question: 'Is my plan fine?',
      history: [],
      excerpts: [],
      blocks: big,
      dataBudget: 1500,
    });
    expect(dataSent.join('').length).toBeLessThanOrEqual(1500);
    expect(text.endsWith('Is my plan fine?')).toBe(true);
  });

  it('is unchanged without data blocks', () => {
    const { text } = buildCoachInput({
      question: 'A question here',
      history: [],
      excerpts: [],
    });
    expect(text).not.toContain("THE ATHLETE'S DATA");
  });
});

describe("the prompt budget (Ollama's default window is 4096 tokens, the persona prompt is ~2.8k characters)", () => {
  const turn = (n: number) => ({
    role: (n % 2 ? 'assistant' : 'user') as 'user' | 'assistant',
    content: 'w'.repeat(500),
  });
  const big = ['plan', 'goals', 'meals', 'catalog', 'intake'].map((title) => ({
    title,
    text: 'z'.repeat(3000),
  }));
  const excerpts = Array.from({ length: 8 }, (_, i) => ({
    page: `zz/p${i}`,
    text: 'e'.repeat(300),
    sources: [
      { work: `zz-${i}`, authors: 'Zz', year: 2001, title: 'Zz', pages: [] },
    ],
  }));

  it('stays within the cap in the worst case (full conversation, longest question, a food question) and still sends vault notes', () => {
    const { text, excerptsSent } = buildCoachInput({
      question: 'q'.repeat(MAX_COACH_QUESTION_CHARS),
      history: [0, 1, 2, 3, 4, 5, 6, 7].map(turn),
      excerpts,
      blocks: big,
      today: '2031-06-02',
      dataBudget: COACH_DATA_BUDGET_DIET_CHARS,
    });
    expect(text.length).toBeLessThanOrEqual(COACH_PROMPT_BUDGET_CHARS + 200);
    expect(excerptsSent.length).toBeGreaterThanOrEqual(2);
  });

  it('lets the data yield to the notes, never the other way round', () => {
    const { text, dataSent, excerptsSent } = buildCoachInput({
      question: 'q'.repeat(MAX_COACH_QUESTION_CHARS),
      history: [0, 1, 2, 3, 4, 5].map(turn),
      excerpts,
      blocks: big,
      dataBudget: COACH_DATA_BUDGET_DIET_CHARS,
    });
    expect(excerptsSent.length).toBeGreaterThan(0);
    expect(dataSent.join('').length).toBeLessThan(COACH_DATA_BUDGET_DIET_CHARS);
    expect(text.endsWith('q'.repeat(MAX_COACH_QUESTION_CHARS))).toBe(true);
  });
});
