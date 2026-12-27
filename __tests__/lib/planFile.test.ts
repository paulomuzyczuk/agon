import {
  PlanFileSchema,
  planKeyOf,
  planWeekNumber,
  staleKeys,
  toSpecs,
} from '@/lib/training/planFile';
import { getLiftDetail, getRunDetail } from '@/lib/training/sessionDetails';

const bw = () => ({ block: 5, week: 3 });

describe('plan file (MZY-521)', () => {
  it('validates sessions and fills the optional fields with null', () => {
    const file = PlanFileSchema.parse({
      sessions: [
        {
          date: '2027-01-05',
          kind: 'bike',
          description: 'Easy Zone 2 ride',
          km: 20,
        },
      ],
    });
    expect(file.sessions[0]).toEqual({
      date: '2027-01-05',
      kind: 'bike',
      description: 'Easy Zone 2 ride',
      km: 20,
      hrCap: null,
      type: null,
      start: null,
      startReason: null,
    });
    expect(() => PlanFileSchema.parse({ sessions: [] })).toThrow();
    expect(() =>
      PlanFileSchema.parse({
        sessions: [{ date: '5 Jan', kind: 'run', description: 'x' }],
      }),
    ).toThrow();
    expect(() =>
      PlanFileSchema.parse({
        sessions: [{ date: '2027-01-05', kind: 'swim', description: 'x' }],
      }),
    ).toThrow();
  });

  it('builds specs keyed by "<date>:<kind>" and stamps block/week', () => {
    const file = PlanFileSchema.parse({
      sessions: [
        {
          date: '2027-01-05',
          kind: 'run',
          description: 'Easy run',
          km: 6.9,
          hrCap: 154,
          type: 'easy',
        },
        {
          date: '2027-01-05',
          kind: 'lift',
          description: 'Lift B',
          type: 'upperStab',
        },
      ],
    });
    const specs = toSpecs(file.sessions, bw);
    expect(specs.map((s) => s.planKey)).toEqual([
      '2027-01-05:run',
      '2027-01-05:lift',
    ]);
    expect(specs[0]).toMatchObject({
      block: 5,
      week: 3,
      targetDistanceKm: 6.9,
      targetHrCap: 154,
    });
    expect(specs[1]).toMatchObject({
      targetDistanceKm: null,
      targetSessionType: 'upperStab',
    });
  });

  it('refuses two sessions of the same kind on one day', () => {
    const file = PlanFileSchema.parse({
      sessions: [
        { date: '2027-01-05', kind: 'run', description: 'a' },
        { date: '2027-01-05', kind: 'run', description: 'b' },
      ],
    });
    expect(() => toSpecs(file.sessions, bw)).toThrow(
      /two run sessions on 2027-01-05/,
    );
  });

  it('retires only unfinished, plan-keyed rows after the cut-off that the file dropped', () => {
    const stored = [
      { planKey: '2027-01-06:run', date: '2027-01-06', status: 'synced' }, // dropped → retire
      { planKey: '2027-01-07:run', date: '2027-01-07', status: 'planned' }, // dropped → retire
      { planKey: '2027-01-08:run', date: '2027-01-08', status: 'completed' }, // done: keep
      { planKey: '2027-01-09:run', date: '2027-01-09', status: 'skipped' }, // already skipped
      { planKey: '2026-12-30:run', date: '2026-12-30', status: 'synced' }, // before the cut-off
      { planKey: null, date: '2027-01-10', status: 'synced' }, // hand-made: never touched
      { planKey: '2027-01-11:run', date: '2027-01-11', status: 'synced' }, // still in the file
    ];
    expect(
      staleKeys(
        stored,
        new Set([planKeyOf('2027-01-11', 'run')]),
        '2027-01-01',
      ),
    ).toEqual(['2027-01-06:run', '2027-01-07:run']);
  });

  it('numbers plan weeks from the Monday of the first date', () => {
    // 2026-12-28 is a Monday
    expect(planWeekNumber('2026-12-28', '2026-12-28')).toBe(1);
    expect(planWeekNumber('2027-01-03', '2026-12-28')).toBe(1);
    expect(planWeekNumber('2027-01-04', '2026-12-28')).toBe(2);
    expect(planWeekNumber('2027-04-18', '2026-12-28')).toBe(16);
    // a first date mid-week still anchors on its Monday
    expect(planWeekNumber('2027-01-04', '2026-12-30')).toBe(2);
  });

  it('reads an optional fixed start time', () => {
    const file = PlanFileSchema.parse({
      sessions: [
        {
          date: '2027-04-18',
          kind: 'run',
          description: 'Race',
          start: '08:00',
          startReason: 'Race start',
        },
        { date: '2027-04-17', kind: 'run', description: 'Shakeout' },
      ],
    });
    expect(file.sessions[0]).toMatchObject({
      start: '08:00',
      startReason: 'Race start',
    });
    expect(file.sessions[1]).toMatchObject({ start: null, startReason: null });
    expect(() =>
      PlanFileSchema.parse({
        sessions: [
          { date: '2027-04-18', kind: 'run', description: 'x', start: '8am' },
        ],
      }),
    ).toThrow();
  });

  it('knows the 2027 lift and run types', () => {
    expect(getLiftDetail('gymB')?.[0]).toEqual({
      exercise: 'Back squat',
      scheme: '4×8',
    });
    expect(getLiftDetail('gymA')).not.toBeNull();
    expect(getLiftDetail('gymC')).not.toBeNull();
    // The retired 2027 types and the legacy 2026 keys stay distinct from gym A/B/C.
    expect(getLiftDetail('upperStab')).toBeNull();
    expect(getLiftDetail('A')?.[0]?.exercise).toBe('Back squat');
    expect(getLiftDetail('gymA')).not.toEqual(getLiftDetail('A'));
    expect(getRunDetail('tempo')?.[0]).toMatch(/Warm-up/);
    expect(getRunDetail('marathon_pace')).not.toBeNull();
    expect(getRunDetail('race')).not.toBeNull();
  });
});
