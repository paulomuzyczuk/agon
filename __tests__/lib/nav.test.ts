import { CATEGORIES, categoryHref, navState, rememberSub } from '@/lib/nav';
import { queuedActions, syncDot } from '@/lib/syncDot';

const cat = (k: string) => CATEGORIES.find((c) => c.key === k)!;

describe('bottom menu map', () => {
  it('has Home, Sports, Body, Insights and Coach with the agreed sub-categories', () => {
    expect(CATEGORIES.map((c) => c.key)).toEqual([
      'home',
      'sports',
      'body',
      'insights',
      'coach',
    ]);
    expect(cat('sports').subs.map((s) => s.label)).toEqual([
      'Lift',
      'Run',
      'Ride',
      'Record',
      'Gear',
    ]);
    expect(cat('body').subs.map((s) => s.label)).toEqual([
      'Health',
      'Nutrition',
      'Wellness',
      'Body comp',
      'Reminders',
    ]);
    expect(cat('insights').subs.map((s) => s.label)).toEqual([
      'Training load',
      'Race predictions',
      'Relative effort',
      'Run compliance',
    ]);
    expect(cat('home').subs).toEqual([]);
    expect(cat('coach')).toMatchObject({
      label: 'Coach',
      href: '/coach',
      subs: [],
    });
  });

  it('every page of the app belongs to exactly one sub-category', () => {
    const hrefs = CATEGORIES.flatMap((c) => c.subs.map((s) => s.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

describe('navState', () => {
  it('finds the category and sub-category of a path', () => {
    expect(navState('/')).toEqual({
      visible: true,
      category: 'home',
      sub: null,
    });
    expect(navState('/lift')).toEqual({
      visible: true,
      category: 'sports',
      sub: 'lift',
    });
    expect(navState('/lift/B')).toMatchObject({
      category: 'sports',
      sub: 'lift',
    });
    expect(navState('/lift/physio')).toMatchObject({
      category: 'sports',
      sub: 'lift',
    });
    expect(navState('/runs/123')).toMatchObject({
      category: 'sports',
      sub: 'run',
    });
    expect(navState('/rides')).toMatchObject({
      category: 'sports',
      sub: 'ride',
    });
    expect(navState('/gear')).toMatchObject({
      category: 'sports',
      sub: 'gear',
    });
    expect(navState('/nutrition')).toMatchObject({
      category: 'body',
      sub: 'nutrition',
    });
    expect(navState('/reminders')).toMatchObject({
      category: 'body',
      sub: 'reminders',
    });
    expect(navState('/body-comp')).toMatchObject({
      category: 'body',
      sub: 'body-comp',
    });
    expect(navState('/training-load')).toMatchObject({
      category: 'insights',
      sub: 'training-load',
    });
    expect(navState('/run-compliance')).toMatchObject({
      category: 'insights',
      sub: 'run-compliance',
    });
  });

  it('lights Coach for its own screen, with no chip row', () => {
    expect(navState('/coach')).toEqual({
      visible: true,
      category: 'coach',
      sub: null,
    });
    expect(navState('/coach/anything')).toMatchObject({ category: 'coach' });
    expect(navState('/coaching')).toMatchObject({ category: null });
    expect(categoryHref(cat('coach'), null)).toBe('/coach');
  });

  it('keeps the bar on unknown pages with nothing highlighted', () => {
    expect(navState('/something-new')).toEqual({
      visible: true,
      category: null,
      sub: null,
    });
  });

  it('hides it during a workout, its summary, the recorder and the login', () => {
    for (const p of ['/lift/session', '/lift/summary', '/record', '/login']) {
      expect(navState(p)).toEqual({
        visible: false,
        category: null,
        sub: null,
      });
    }
  });

  it('matches whole path segments, not prefixes of other names', () => {
    expect(navState('/lifting-notes').category).toBeNull();
    expect(navState('/recording').visible).toBe(true);
    expect(navState('/runs-archive').sub).toBeNull();
  });
});

describe('category taps remember the last sub-category', () => {
  it('goes to the last-used sub-category, else the default', () => {
    expect(categoryHref(cat('sports'), null)).toBe('/lift');
    expect(categoryHref(cat('sports'), 'ride')).toBe('/rides');
    expect(categoryHref(cat('body'), 'wellness')).toBe('/wellness');
  });

  it('ignores a remembered key that no longer exists', () => {
    expect(categoryHref(cat('body'), 'retired-page')).toBe('/health');
    expect(categoryHref(cat('home'), 'x')).toBe('/');
  });

  it('records only real sub-category visits', () => {
    const empty: Record<string, string> = {};
    const a = rememberSub(empty, navState('/rides'));
    expect(a).toEqual({ sports: 'ride' });
    expect(rememberSub(a, navState('/rides'))).toBe(a); // unchanged: same object
    expect(rememberSub(a, navState('/'))).toBe(a); // home has no subs
    expect(rememberSub(a, navState('/lift/session'))).toBe(a); // hidden screens do not count
    expect(rememberSub(a, navState('/health'))).toEqual({
      sports: 'ride',
      body: 'health',
    });
  });
});

describe('sync dot', () => {
  it('flags pending and failed, failed first', () => {
    expect(syncDot([])).toBeNull();
    expect(syncDot([{ status: 'pending' }])).toBe('pending');
    expect(syncDot([{ status: 'pending' }, { status: 'failed' }])).toBe(
      'failed',
    );
  });
});

describe('queuedActions (MZY-622)', () => {
  const m = (id: string, group: string) => ({
    kind: 'mutation' as const,
    id,
    seq: Number(id.slice(1)),
    capturedAt: '2031-01-01T00:00:00Z',
    label: 'Lift C',
    attempts: 0,
    status: 'pending' as const,
    lastError: null,
    group,
    mutation: {
      table: 'lifting_sets',
      id: 'x',
      field: 'reps',
      value: 1,
      hlc: 'h',
      origin: 'human' as const,
    },
  });
  it('counts athlete actions, not the field writes of each one', () => {
    // 17 field mutations from 2 actions read as "2", like the sync bar.
    const entries = [
      ...Array.from({ length: 10 }, (_, i) => m(`a${i}`, 'g1')),
      ...Array.from({ length: 7 }, (_, i) => m(`b${i + 10}`, 'g2')),
    ];
    expect(queuedActions(entries)).toBe(2);
    expect(queuedActions([])).toBe(0);
  });
});
