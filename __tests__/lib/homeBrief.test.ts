import {
  buildReminders,
  buildVerdict,
  dateLine,
  sessionTitle,
  type HomeBrief,
  type PlannedToday,
} from '@/lib/homeBrief';

// Fictional fixtures (MZY-615): a far-future date, invented sessions.
const lift = (over: Partial<PlannedToday> = {}): PlannedToday => ({
  kind: 'lift',
  description: 'Lift C — pull / posterior chain',
  startTime: null,
  status: 'synced',
  ...over,
});
const run = (over: Partial<PlannedToday> = {}): PlannedToday => ({
  kind: 'run',
  description: 'Easy run',
  startTime: null,
  status: 'synced',
  ...over,
});
const text = (parts: { text: string }[]) => parts.map((p) => p.text).join('');

describe('dateLine', () => {
  it('names the weekday, day and month', () => {
    expect(dateLine('2031-06-01')).toBe('Sunday 1 June');
    expect(dateLine('2031-12-31')).toBe('Wednesday 31 December');
  });
});

describe('sessionTitle', () => {
  it('uses the part of the description before the dash', () => {
    expect(sessionTitle(lift())).toBe('Lift C');
    expect(sessionTitle(run({ description: 'Long run' }))).toBe('Long run');
  });
  it('falls back to the kind when there is no description', () => {
    expect(sessionTitle({ kind: 'bike', description: null })).toBe('Ride');
    expect(sessionTitle({ kind: 'run', description: null })).toBe('Run');
  });
});

describe('buildVerdict', () => {
  it('one open session in the evening is "tonight", with the session highlighted', () => {
    const v = buildVerdict([lift()], 17, null);
    expect(text(v)).toBe('Lift C tonight.');
    expect(v[0]).toEqual({ text: 'Lift C', accent: true });
  });
  it('the same session in the morning is "today"', () => {
    expect(text(buildVerdict([lift()], 8, null))).toBe('Lift C today.');
  });
  it('a pinned start time wins over the part of the day', () => {
    expect(text(buildVerdict([run({ startTime: '18:30' })], 8, null))).toBe('Easy run at 18:30.');
  });
  it('two open sessions are joined and share the part of the day', () => {
    expect(text(buildVerdict([run({ startTime: '07:00' }), lift()], 9, null))).toBe(
      'Easy run and Lift C today.',
    );
  });
  it('a finished session is said to be done, and completed ones are left out of the open list', () => {
    expect(text(buildVerdict([lift({ status: 'completed' })], 20, null))).toBe(
      'Lift C done. Nothing else is planned.',
    );
    expect(text(buildVerdict([run({ status: 'completed' }), lift()], 9, null))).toBe('Lift C today.');
  });
  it('a rest row is a rest day; no rows at all is just nothing planned', () => {
    expect(text(buildVerdict([{ kind: 'rest', description: 'Rest', startTime: null, status: 'planned' }], 9, null))).toBe(
      'Rest day. The plan says rest.',
    );
    expect(text(buildVerdict([], 9, null))).toBe('Nothing is planned today.');
  });
  it('an active illness is named with its day count, never prescribing anything', () => {
    const out = text(buildVerdict([lift()], 9, { kind: 'flu', day: 3 }));
    expect(out).toBe('Lift C today. Flu, day 3: check how you feel first.');
    expect(out).not.toMatch(/rest|skip|stop/i);
  });
  it('never claims a readiness it does not have', () => {
    expect(text(buildVerdict([lift()], 9, null))).not.toMatch(/ready|readiness/i);
  });
});

describe('buildReminders', () => {
  const base: HomeBrief = {
    date: '2031-06-10',
    planned: [],
    sleep: { date: '2031-06-10', minutes: 430, startAt: null, endAt: null, stages: null, manual: false, napMinutes: 0 },
    lastWeightDate: '2031-06-08',
  };
  it('lists nothing when the data is there', () => {
    expect(buildReminders(base)).toEqual([]);
  });
  it('asks for sleep when last night has no data', () => {
    const r = buildReminders({ ...base, sleep: null });
    expect(r.map((x) => x.key)).toEqual(['sleep']);
    expect(r[0]!.href).toBe('/wellness#log-sleep'); // opens the entry form (MZY-652)
  });
  it('asks for weight after 7 days, naming the age, or when none exists', () => {
    const old = buildReminders({ ...base, lastWeightDate: '2031-06-01' });
    expect(old).toEqual([{ key: 'weight', label: 'No weight for 9 days', href: '/body-comp' }]);
    expect(buildReminders({ ...base, lastWeightDate: '2031-06-03' })).toEqual([]); // exactly 7 days
    expect(buildReminders({ ...base, lastWeightDate: null })[0]!.label).toBe('No weight logged yet');
  });
});
