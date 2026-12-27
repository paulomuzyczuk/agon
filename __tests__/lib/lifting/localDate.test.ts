import { clock, localDateISO } from '@/lib/lifting/localDate';

describe('localDate', () => {
  it('uses the local calendar day, not UTC', () => {
    // 23:30 local on 31 Dec is already the next day in UTC for a UTC-offset-free build; construct by parts.
    expect(localDateISO(new Date(2031, 11, 31, 23, 30))).toBe('2031-12-31');
    expect(localDateISO(new Date(2031, 0, 5, 0, 5))).toBe('2031-01-05');
  });
  it('formats clocks', () => {
    expect(clock(135)).toBe('2:15');
    expect(clock(5)).toBe('0:05');
    expect(clock(3725)).toBe('1:02:05');
    expect(clock(-3)).toBe('0:00');
  });
});
