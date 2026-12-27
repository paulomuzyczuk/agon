import { CATEGORIES, categoryHref, navState, rememberSub } from '@/lib/nav';
import { syncDot } from '@/lib/syncDot';

const cat = (k: string) => CATEGORIES.find((c) => c.key === k)!;

describe('bottom menu map', () => {
  it('has Home, Sports, Body and Insights with the agreed sub-categories', () => {
    expect(CATEGORIES.map((c) => c.key)).toEqual([
      'home',
      'sports',
      'body',
      'insights',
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
    ]);
    expect(cat('insights').subs.map((s) => s.label)).toEqual([
      'Training load',
      'Race predictions',
      'Relative effort',
      'Run compliance',
    ]);
    expect(cat('home').subs).toEqual([]);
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
