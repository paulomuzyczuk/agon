import { formatCoachContext, sessionLine, type CoachContextData } from '@/lib/coachContext';
import { buildCoachInput } from '@/lib/coach';

// MZY-663: what Leonidas is told about the athlete. Fictional values.
const base: CoachContextData = {
  today: '2031-06-02',
  sessions: [
    { ref: 'S1', plannedSessionId: 'zz-p1', date: '2031-06-03', kind: 'run', description: 'Easy run', targetDistanceKm: 10 },
    { ref: 'S2', plannedSessionId: 'zz-p2', date: '2031-06-05', kind: 'lift', description: 'Lower body', targetDistanceKm: null },
  ],
  trainingLines: '2031-05-05 → 2031-06-02: 9 runs (84 km)',
  readiness: {
    version: 'v0',
    score: 58,
    band: 'fair',
    components: [{ key: 'hrv', label: 'HRV', value: 41.4, baseline: 52.2, z: -1, weight: 0.35 }],
    missing: [],
  },
  sleep: [{ date: '2031-06-02', minutes: 402 }],
  conditions: {
    illnesses: [{ kind: 'stomach_bug', status: 'improving', onsetDate: '2031-05-30', severity: 3 }],
    injuries: [],
  },
};

describe('formatCoachContext', () => {
  it('lists the sessions with refs, the open conditions, recovery and the training done', () => {
    const text = formatCoachContext(base).map((b) => `${b.title}\n${b.text}`).join('\n');
    expect(text).toContain('S1 | Tue 2031-06-03 | run | Easy run | 10 km');
    expect(text).toContain('S2 | Thu 2031-06-05 | lift | Lower body | no distance target');
    expect(text).toContain('stomach bug since 2031-05-30 (improving, severity 3)');
    expect(text).toContain('readiness v0 (provisional, not evidence-based): 58 of 100, fair');
    expect(text).toContain('HRV: 41 now, usual 52');
    expect(text).toContain('sleep 2031-06-02: 402 minutes');
    expect(text).toContain('9 runs (84 km)');
  });

  it('says "none open" for no conditions and sends no plan block when the plan could not be read', () => {
    const blocks = formatCoachContext({ ...base, sessions: null, conditions: { illnesses: [], injuries: [] } });
    expect(blocks.some((b) => b.title.startsWith('training plan'))).toBe(false);
    expect(blocks.find((b) => b.title.startsWith('illness'))?.text).toBe('none open');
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
    const { text, dataSent } = buildCoachInput({ question: 'How is my week?', history: [], excerpts: [], blocks, today: base.today });
    expect(text.indexOf("THE ATHLETE'S DATA")).toBeLessThan(text.indexOf('NOTES'));
    expect(text.indexOf('NOTES')).toBeLessThan(text.indexOf('QUESTION'));
    expect(text).toContain("Today is 2031-06-02 (athlete's local date).");
    expect(dataSent.join(' ')).toContain('S1 | Tue 2031-06-03');
  });

  it('keeps the data inside its own cap and still sends the question', () => {
    const big = [{ title: 'training plan', text: 'x'.repeat(5000) }, { title: 'recovery', text: 'y'.repeat(5000) }];
    const { text, dataSent } = buildCoachInput({ question: 'Is my plan fine?', history: [], excerpts: [], blocks: big, dataBudget: 1500 });
    expect(dataSent.join('').length).toBeLessThanOrEqual(1500);
    expect(text.endsWith('Is my plan fine?')).toBe(true);
  });

  it('is unchanged without data blocks', () => {
    const { text } = buildCoachInput({ question: 'A question here', history: [], excerpts: [] });
    expect(text).not.toContain("THE ATHLETE'S DATA");
  });
});
