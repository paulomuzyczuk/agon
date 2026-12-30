import {
  buildHintNote,
  buildKneeNote,
  groupHistory,
  routineCodeFromPlan,
  type KneeInput,
  type LiftHintExercise,
} from '@/lib/homeLift';

// Fictional exercises and dates (MZY-615).
const ex = (over: Partial<LiftHintExercise> = {}): LiftHintExercise => ({
  exercise: 'Zz Side raise',
  repMin: 8,
  repMax: 12,
  incrementKg: 1,
  history: [
    [
      { weightKg: 8, reps: 12, rpe: 8 },
      { weightKg: 8, reps: 11, rpe: 8 },
      { weightKg: 8, reps: 10, rpe: 9 },
    ],
  ],
  ...over,
});

describe('buildHintNote', () => {
  it('asks for the top of the range on every set, quoting the last sets', () => {
    expect(buildHintNote('C', [ex()])).toEqual({
      routine: 'C',
      title: 'Progress hint: zz side raise 8 kg × 11',
      text: 'Last time 12, 11, 10 at 8 kg. Aim for 11 on every set.',
    });
  });
  it('adds weight when every set reached the top at a sustainable effort', () => {
    const h = buildHintNote('C', [
      ex({
        history: [
          [
            { weightKg: 8, reps: 12, rpe: 8 },
            { weightKg: 8, reps: 12, rpe: 9 },
          ],
        ],
      }),
    ]);
    expect(h?.title).toBe('Progress hint: zz side raise 9 kg × 8');
    expect(h?.text).toBe(
      'Last time 12, 12 at 8 kg. Every set reached 12. Add weight and start the range again.',
    );
  });
  it('picks the weight increase over a plain extra rep, whatever the order', () => {
    const rep = ex({ exercise: 'Zz Row' });
    const up = ex({
      exercise: 'Zz Press',
      history: [[{ weightKg: 40, reps: 12, rpe: null }]],
    });
    expect(buildHintNote('A', [rep, up])?.title).toContain('zz press 41 kg');
  });
  it('keeps the plan order between equal reasons', () => {
    expect(
      buildHintNote('A', [
        ex({ exercise: 'Zz One' }),
        ex({ exercise: 'Zz Two' }),
      ])?.title,
    ).toContain('zz one');
  });
  it('is null when nothing has history', () => {
    expect(
      buildHintNote('C', [ex({ history: [] }), ex({ history: [[]] })]),
    ).toBeNull();
    expect(buildHintNote('C', [])).toBeNull();
  });
  it('only quotes the sets at the working weight', () => {
    const h = buildHintNote('C', [
      ex({
        history: [
          [
            { weightKg: 10, reps: 9, rpe: null },
            { weightKg: 6, reps: 12, rpe: null },
          ],
        ],
      }),
    ]);
    expect(h?.text).toMatch(/^Last time 9 at 10 kg\./);
  });
});

describe('routineCodeFromPlan', () => {
  it('reads the code the plan names', () => {
    expect(routineCodeFromPlan('Lift C — pull / posterior chain')).toBe('C');
    expect(routineCodeFromPlan('Easy run')).toBeNull();
    expect(routineCodeFromPlan(null)).toBeNull();
  });
});

describe('groupHistory', () => {
  const row = (session: string, date: string, set: number, reps: number) => ({
    exercise: 'Zz Curl',
    sessionId: session,
    date,
    createdAt: `${date}T10:00:00.000Z`,
    setNumber: set,
    weightKg: 20,
    reps,
    rpe: null,
  });
  it('keeps the two newest sessions, newest first, sets in logged order', () => {
    const g = groupHistory([
      row('s1', '2031-05-01', 1, 8),
      row('s3', '2031-05-20', 2, 10),
      row('s3', '2031-05-20', 1, 11),
      row('s2', '2031-05-10', 1, 9),
    ]);
    expect(g.get('Zz Curl')!.map((s) => s.map((x) => x.reps))).toEqual([
      [11, 10],
      [9],
    ]);
  });
});

describe('buildKneeNote', () => {
  const physio = { weekdays: [1, 3, 5], endsOn: '2031-12-31' };
  const base = (over: Partial<KneeInput> = {}): KneeInput => ({
    checks: ['fine', 'fine', 'fine'],
    activeInjury: false,
    physio,
    physioDoneToday: false,
    today: '2031-06-01', // a Sunday
    ...over,
  });
  it('reports fine on the last 3 lifts and the next physio day', () => {
    expect(buildKneeNote(base())).toEqual({
      title: 'Knee: fine on the last 3 lifts',
      text: 'Home physio is on for Monday.',
      attention: false,
      physioChip: true,
    });
  });
  it('is absent without a check and without an active knee injury', () => {
    expect(buildKneeNote(base({ checks: [] }))).toBeNull();
  });
  it('shows with an active injury and no check yet, as something to look at', () => {
    expect(
      buildKneeNote(base({ checks: [], activeInjury: true })),
    ).toMatchObject({
      title: 'Knee: no check logged yet',
      attention: true,
    });
  });
  it('names a sore or painful latest check', () => {
    expect(
      buildKneeNote(base({ checks: ['sore', 'fine', 'fine'] })),
    ).toMatchObject({
      title: 'Knee: sore at the last lift',
      attention: true,
    });
    expect(buildKneeNote(base({ checks: ['pain'] }))?.title).toBe(
      'Knee: pain at the last lift',
    );
  });
  it('mentions an earlier problem when the latest check is fine', () => {
    expect(
      buildKneeNote(base({ checks: ['fine', 'pain', 'fine'] })),
    ).toMatchObject({
      title: 'Knee: fine at the last lift, pain before',
      attention: false,
    });
  });
  it('counts only the last 3 checks and handles a single one', () => {
    expect(
      buildKneeNote(base({ checks: ['fine', 'fine', 'fine', 'pain'] }))?.title,
    ).toBe('Knee: fine on the last 3 lifts');
    expect(buildKneeNote(base({ checks: ['fine'] }))?.title).toBe(
      'Knee: fine at the last lift',
    );
  });
  it('says physio is on today, or done, and drops the chip once done', () => {
    const monday = '2031-06-02';
    expect(buildKneeNote(base({ today: monday }))?.text).toBe(
      'Home physio is on today.',
    );
    expect(
      buildKneeNote(base({ today: monday, physioDoneToday: true })),
    ).toMatchObject({
      text: 'Home physio done today.',
      physioChip: false,
    });
  });
  it('has no physio sentence of its own after the routine ended or when there is none', () => {
    expect(
      buildKneeNote(base({ physio: { weekdays: [1], endsOn: '2031-05-01' } })),
    ).toMatchObject({
      text: 'No home physio is scheduled.',
      physioChip: false,
    });
    expect(buildKneeNote(base({ physio: null }))?.text).toBe(
      'No home physio is scheduled.',
    );
  });
  it('skips days past the end date when looking for the next physio day', () => {
    expect(
      buildKneeNote(base({ physio: { weekdays: [1], endsOn: '2031-06-01' } }))
        ?.text,
    ).toBe('No home physio is scheduled.');
  });
});
