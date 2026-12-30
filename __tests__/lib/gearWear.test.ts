import {
  DEFAULT_SHOE_REPLACE_KM,
  gearMeta,
  groupGear,
  wearLimitKm,
  wearOf,
} from '@/lib/gear';

// The Gear page's pure rules (MZY-689): the wear limit, the bar, the groups, the meta line.

describe('wearLimitKm', () => {
  it('gives every shoe 700 km unless its own number says otherwise', () => {
    expect(DEFAULT_SHOE_REPLACE_KM).toBe(700);
    expect(wearLimitKm('shoe', null)).toBe(700);
    expect(wearLimitKm('shoe', 550)).toBe(550);
  });

  it('ignores a stored zero or negative, which the column forbids anyway', () => {
    expect(wearLimitKm('shoe', 0)).toBe(700);
    expect(wearLimitKm('shoe', -5)).toBe(700);
  });

  it('has no limit for bikes and sensors, whatever is stored', () => {
    for (const c of ['bike', 'hrm', 'watch', 'wristband', 'other']) {
      expect(wearLimitKm(c, null)).toBeNull();
      expect(wearLimitKm(c, 900)).toBeNull();
    }
  });
});

describe('wearOf', () => {
  it('reads the share of the limit and stays accent under 90 percent', () => {
    const w = wearOf(488, 700);
    expect(w?.percent).toBe(70); // rounded for the caption
    expect(w?.fillPercent).toBeCloseTo(69.714, 3); // exact for the bar
    expect(w?.state).toBe('ok');
    expect(wearOf(0, 700)).toEqual({ percent: 0, fillPercent: 0, state: 'ok' });
  });

  it('turns to "soon" at exactly 90 percent and not a hair before', () => {
    expect(wearOf(629.9, 700)?.state).toBe('ok');
    expect(wearOf(630, 700)?.state).toBe('soon');
  });

  it('is "over" from 100 percent, with the bar full and the percentage uncapped', () => {
    expect(wearOf(700, 700)).toMatchObject({
      percent: 100,
      fillPercent: 100,
      state: 'over',
    });
    expect(wearOf(784, 700)).toEqual({
      percent: 112,
      fillPercent: 100,
      state: 'over',
    });
  });

  it('treats a missing distance as none and has no wear without a limit', () => {
    expect(wearOf(null, 700)).toEqual({
      percent: 0,
      fillPercent: 0,
      state: 'ok',
    });
    expect(wearOf(488, null)).toBeNull();
    expect(wearOf(488, 0)).toBeNull();
  });
});

describe('groupGear', () => {
  const g = (name: string, category: string, retired = false) => ({
    name,
    category,
    retired,
  });

  it('groups by category in the order Shoes, Bikes, Sensors, Other and keeps item order', () => {
    const out = groupGear([
      g('H9', 'hrm'),
      g('Ghost', 'shoe'),
      g('Silex', 'bike'),
      g('Novablast', 'shoe'),
      g('Strap', 'wristband'),
      g('Thing', 'other'),
    ]);
    expect(
      out.groups.map((x) => [x.label, x.items.map((i) => i.name)]),
    ).toEqual([
      ['Shoes', ['Ghost', 'Novablast']],
      ['Bikes', ['Silex']],
      ['Sensors', ['H9', 'Strap']],
      ['Other', ['Thing']],
    ]);
  });

  it('leaves empty groups out and puts retired gear apart, never in a group', () => {
    const out = groupGear([g('Old', 'shoe', true), g('Silex', 'bike')]);
    expect(out.groups.map((x) => x.label)).toEqual(['Bikes']);
    expect(out.retired.map((i) => i.name)).toEqual(['Old']);
  });

  it('files an unknown category under Other rather than dropping it', () => {
    expect(groupGear([g('X', 'mystery')]).groups[0]?.label).toBe('Other');
  });

  it('is empty for no gear', () => {
    expect(groupGear([])).toEqual({ groups: [], retired: [] });
  });
});

describe('gearMeta', () => {
  it('names the brand of a shoe or bike alone, the brand and kind of a sensor, the kind when there is no brand', () => {
    expect(gearMeta('shoe', 'Brooks', 49)).toBe('Brooks · 49 activities');
    expect(gearMeta('hrm', 'Garmin', 70)).toBe('Garmin HRM · 70 activities');
    expect(gearMeta('shoe', null, 23)).toBe('Shoe · 23 activities');
    expect(gearMeta('bike', null, 43)).toBe('Bike · 43 activities');
  });

  it('says "1 activity" in the singular', () => {
    expect(gearMeta('shoe', null, 1)).toBe('Shoe · 1 activity');
    expect(gearMeta('shoe', null, 0)).toBe('Shoe · 0 activities');
  });
});
