import {
  ACTIVITY_NAME_MAX,
  defaultActivityName,
  normalizeActivityName,
} from '@/lib/activityName';

const at = (iso: string) => Date.parse(iso);

describe('defaultActivityName', () => {
  it('names the part of day in the given time zone', () => {
    // 08:30 UTC is 09:30 in Berlin (winter) and 08:30 in UTC.
    expect(defaultActivityName('run', at('2026-12-11T08:30:00Z'), 'UTC')).toBe(
      'Morning Run',
    );
    expect(
      defaultActivityName('ride', at('2026-12-11T12:30:00Z'), 'Europe/Berlin'),
    ).toBe('Lunch Ride');
    expect(defaultActivityName('ride', at('2026-12-11T15:00:00Z'), 'UTC')).toBe(
      'Afternoon Ride',
    );
    expect(defaultActivityName('run', at('2026-12-11T19:00:00Z'), 'UTC')).toBe(
      'Evening Run',
    );
  });

  it('treats the small hours and late night as Night', () => {
    expect(defaultActivityName('run', at('2026-12-11T02:00:00Z'), 'UTC')).toBe(
      'Night Run',
    );
    expect(defaultActivityName('run', at('2026-12-11T23:30:00Z'), 'UTC')).toBe(
      'Night Run',
    );
  });

  it('uses the boundary hour of the later bucket', () => {
    expect(defaultActivityName('run', at('2026-12-11T05:00:00Z'), 'UTC')).toBe(
      'Morning Run',
    );
    expect(defaultActivityName('run', at('2026-12-11T12:00:00Z'), 'UTC')).toBe(
      'Lunch Run',
    );
  });
});

describe('normalizeActivityName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeActivityName('  Easy   loop \n')).toBe('Easy loop');
  });
  it('maps blank, null and undefined to null', () => {
    expect(normalizeActivityName('   ')).toBeNull();
    expect(normalizeActivityName(null)).toBeNull();
    expect(normalizeActivityName(undefined)).toBeNull();
  });
  it('caps the length', () => {
    expect(normalizeActivityName('x'.repeat(300))).toHaveLength(
      ACTIVITY_NAME_MAX,
    );
  });
});
