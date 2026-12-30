import type { CoachExcerpt } from '@/lib/coach';
import {
  conflictNote,
  restNote,
  coachAnswerSchema,
  validatePlanProposal,
  type ActiveConditions,
  type PlanProposalDraft,
  type SessionTarget,
  type StoredPlanProposal,
} from '@/lib/coachProposal';

// Fictional sessions, pages and conditions (MZY-663).
const sessions: SessionTarget[] = [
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
  {
    ref: 'S3',
    plannedSessionId: 'zz-p3',
    date: '2031-06-07',
    kind: 'run',
    description: 'Long run',
    targetDistanceKm: 20,
  },
];
const none: ActiveConditions = { illnesses: [], injuries: [] };
const flu: ActiveConditions = {
  illnesses: [
    { kind: 'flu', status: 'active', onsetDate: '2031-06-01', severity: 4 },
  ],
  injuries: [],
};
const excerptsSent: CoachExcerpt[] = [
  {
    id: 'E1',
    text: 'Cut the long run to 12 km in a hold-back week.',
    sources: [
      {
        work: 'zz-book',
        authors: 'Zz & Yy',
        year: 2001,
        title: 'The Zz Book of Training',
        pages: ['12-14'],
      },
    ],
  },
];
const SOURCE_LINE = 'Zz & Yy (2001), The Zz Book of Training, pp. 12-14';
const supportingTexts = [
  'Cut the long run to 12 km in a hold-back week.',
  'S1 | 10 km',
  'Long run 20 km',
  'lighten my week',
];

const draft = (over: Partial<PlanProposalDraft> = {}): PlanProposalDraft => ({
  session: 'S3',
  date: null,
  targetDistanceKm: 12,
  note: null,
  reason: 'The sources suggest a shorter long run in a hold-back week.',
  sources: ['E1'],
  ...over,
});

const check = (d: PlanProposalDraft, conditions = none, today = '2031-06-02') =>
  validatePlanProposal({
    draft: d,
    sessions,
    conditions,
    today,
    excerptsSent,
    supportingTexts,
  });

describe('validatePlanProposal', () => {
  it('accepts a lowered distance that is in the data, with a sent excerpt as evidence, and spells out before and after', () => {
    const v = check(draft());
    expect(v).toMatchObject({
      ok: true,
      proposal: {
        kind: 'plan_adjustment',
        session: { plannedSessionId: 'zz-p3' },
        from: { date: '2031-06-07', targetDistanceKm: 20 },
        to: { date: '2031-06-07', targetDistanceKm: 12 },
        patch: { targetDistanceKm: 12 },
        sources: [SOURCE_LINE],
        conflict: null,
      },
    });
  });

  it('refuses a session ref the model was not shown', () => {
    expect(check(draft({ session: 'S9' }))).toEqual({
      ok: false,
      reason: 'session S9 is not in the plan it was shown',
    });
  });

  it('refuses to raise or keep a distance, and a distance on a session with none', () => {
    expect(check(draft({ session: 'S1', targetDistanceKm: 12 }))).toMatchObject(
      { ok: false },
    );
    expect(check(draft({ session: 'S3', targetDistanceKm: 20 }))).toMatchObject(
      { ok: false },
    );
    expect(check(draft({ session: 'S2', targetDistanceKm: 5 }))).toMatchObject({
      ok: false,
      reason: 'the session has no distance to lower',
    });
  });

  it('refuses a distance that is not written in the data or the sources', () => {
    const v = check(
      draft({ targetDistanceKm: 13, reason: 'A shorter long run helps.' }),
    );
    expect(v).toMatchObject({ ok: false });
    expect((v as { reason: string }).reason).toContain('13');
  });

  it('allows a move only from today to 14 days ahead, and not onto the same day', () => {
    const move = (date: string) =>
      check(
        draft({
          session: 'S1',
          targetDistanceKm: null,
          date,
          reason: 'Move it a day.',
        }),
      );
    expect(move('2031-06-04')).toMatchObject({
      ok: true,
      proposal: { patch: { date: '2031-06-04' }, to: { date: '2031-06-04' } },
    });
    expect(move('2031-06-01')).toMatchObject({ ok: false });
    expect(move('2031-06-17')).toMatchObject({ ok: false });
    expect(move('2031-06-16')).toMatchObject({ ok: true });
    expect(move('2031-02-31')).toMatchObject({ ok: false });
    expect(move('2031-06-03')).toMatchObject({
      ok: false,
      reason: 'it changes nothing',
    });
  });

  it('refuses a proposal that names no source that was used', () => {
    expect(check(draft({ sources: [] }))).toMatchObject({
      ok: false,
      reason: 'it names no source that was used',
    });
    expect(check(draft({ sources: ['E9'] }))).toMatchObject({
      ok: false,
    });
  });

  it('adds the conflict note itself when an illness is open and the change does not lower the load', () => {
    const move = check(
      draft({
        session: 'S1',
        targetDistanceKm: null,
        date: '2031-06-04',
        reason: 'Move it a day.',
      }),
      flu,
    );
    expect(move).toMatchObject({ ok: true });
    expect(
      (move as { proposal: { conflict: string } }).proposal.conflict,
    ).toContain('flu since 2031-06-01 (active, severity 4)');
    const lighter = check(draft(), flu);
    expect(
      (lighter as { proposal: { conflict: string | null } }).proposal.conflict,
    ).toBeNull();
  });
});

describe('rest proposals (MZY-665)', () => {
  const rest = (over: Partial<PlanProposalDraft> = {}) =>
    draft({
      session: 'S1',
      targetDistanceKm: null,
      date: '2031-06-05',
      rest: true,
      note: 'model words that must not be kept',
      reason: 'Resting heart rate is high; rest the run.',
      ...over,
    });

  it('moves the session off its day with a note the server writes, and marks it as a rest', () => {
    const v = check(rest()) as { ok: true; proposal: StoredPlanProposal };
    expect(v.ok).toBe(true);
    expect(v.proposal.rest).toBe(true);
    expect(v.proposal.patch).toEqual({
      date: '2031-06-05',
      note: restNote('2031-06-03'),
    });
    expect(v.proposal.from.date).toBe('2031-06-03');
    expect(v.proposal.to.date).toBe('2031-06-05');
    expect(JSON.stringify(v.proposal)).not.toContain('model words');
  });

  it('refuses a rest with no new date, the same day, or a date outside the window', () => {
    expect(check(rest({ date: null }))).toMatchObject({ ok: false });
    expect(check(rest({ date: '2031-06-03' }))).toMatchObject({ ok: false });
    expect(check(rest({ date: '2031-07-30' }))).toMatchObject({ ok: false });
    expect(check(rest({ date: '2031-06-01' }))).toMatchObject({ ok: false });
  });

  it('refuses a rest that also changes a distance, an unknown ref, and one with no sent page', () => {
    expect(check(rest({ targetDistanceKm: 5 }))).toMatchObject({ ok: false });
    expect(check(rest({ session: 'S9' }))).toMatchObject({ ok: false });
    expect(check(rest({ sources: ['zz/other'] }))).toMatchObject({ ok: false });
  });

  it('keeps the illness conflict note, since the session still happens later', () => {
    const v = check(rest(), flu) as { proposal: { conflict: string } };
    expect(v.proposal.conflict).toContain('flu since');
  });

  it('parses from the model as a plan proposal', () => {
    const parsed = coachAnswerSchema.parse({
      answer: 'Rest.',
      sources: ['zz/deload'],
      proposal: {
        kind: 'plan_adjustment',
        session: 'S1',
        date: '2031-06-05',
        rest: true,
        reason: 'High resting heart rate.',
        sources: ['zz/deload'],
      },
    });
    expect(parsed.proposal).toMatchObject({ rest: true });
  });
});

describe('conflictNote', () => {
  it('is empty with nothing open, and names every open condition without notes', () => {
    expect(conflictNote(none, false)).toBeNull();
    const note = conflictNote(
      {
        ...flu,
        injuries: [
          {
            bodyPart: 'left knee',
            status: 'improving',
            onsetDate: '2031-05-20',
            severity: null,
          },
        ],
      },
      false,
    );
    expect(note).toContain('left knee since 2031-05-20 (improving)');
    expect(note).toContain('check with a professional');
  });
});

describe('coachAnswerSchema', () => {
  it('keeps the answer when the proposal is malformed, and drops only the proposal', () => {
    const r = coachAnswerSchema.parse({
      answer: 'Fine.',
      sources: [],
      proposal: { session: 'long run', reason: 'x' },
    });
    expect(r.answer).toBe('Fine.');
    expect(r.proposal).toBeNull();
  });
  it('parses a well-formed proposal', () => {
    const r = coachAnswerSchema.parse({
      answer: 'Ok.',
      sources: [],
      proposal: {
        session: 'S2',
        date: '2031-06-06',
        reason: 'Rest first.',
        sources: ['zz/a'],
      },
    });
    expect(r.proposal).toMatchObject({ session: 'S2', date: '2031-06-06' });
  });
});

describe('validatePlanProposal with a goal race (MZY-670)', () => {
  const race = {
    plannedSessionId: 'zz-p3',
    name: 'Fictional Marathon',
    date: '2031-06-07',
    priority: 'A' as const,
  };
  const withRaces = (d: PlanProposalDraft, races = [race]) =>
    validatePlanProposal({
      draft: d,
      sessions,
      conditions: none,
      today: '2031-06-02',
      excerptsSent,
      supportingTexts,
      races,
    });

  it('refuses to change the race itself, naming it', () => {
    expect(withRaces(draft())).toEqual({
      ok: false,
      reason: 'session is the race Fictional Marathon; only you change a race',
    });
  });

  it('adds a server-written note when a change lands in the final week, and still accepts it', () => {
    const v = withRaces(
      draft({
        session: 'S1',
        targetDistanceKm: null,
        date: '2031-06-06',
        reason: 'The sources suggest a shorter long run in a hold-back week.',
      }),
    );
    expect(v).toMatchObject({
      ok: true,
      proposal: {
        conflict: expect.stringContaining(
          'final week before Fictional Marathon',
        ),
      },
    });
  });

  it('leaves a change far from any race as it was', () => {
    const far = { ...race, plannedSessionId: 'zz-other', date: '2031-09-01' };
    expect(withRaces(draft(), [far])).toMatchObject({
      ok: true,
      proposal: { conflict: null },
    });
  });
});
