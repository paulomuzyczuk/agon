import {
  notificationId,
  planDeviceNotifications,
  type PlanFacts,
} from '@/lib/reminderPlan';
import type { ReminderRule } from '@/lib/reminders';

// MZY-654: what the phone schedules. Fictional rules, far-future dates; Berlin
// (UTC+1 in winter, UTC+2 in summer; the clocks go forward on 2031-03-30).
const TZ = 'Europe/Berlin';
const rule = (over: Partial<ReminderRule> = {}): ReminderRule => ({
  id: 'zz-rule-1',
  title: "Log last night's sleep",
  message: null,
  daysOfWeek: [],
  onceDate: null,
  timeOfDay: '09:00',
  skipIf: 'none',
  link: '/wellness#log-sleep',
  channels: ['device'],
  enabled: true,
  ...over,
});
const none: PlanFacts = { sleepLoggedToday: false, weightLoggedToday: false };
const at = (iso: string) => new Date(iso);

describe('notificationId', () => {
  it('is stable, positive and fits a 32-bit int', () => {
    const a = notificationId('zz-rule-1', '2031-01-15');
    expect(a).toBe(notificationId('zz-rule-1', '2031-01-15'));
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(0x7fffffff);
  });
  it('differs between rules and between days (no collisions over a year of two rules)', () => {
    const ids = new Set<number>();
    for (const r of ['zz-a', 'zz-b']) {
      for (let d = 0; d < 365; d++) {
        const date = new Date(Date.UTC(2031, 0, 1 + d))
          .toISOString()
          .slice(0, 10);
        ids.add(notificationId(r, date));
      }
    }
    expect(ids.size).toBe(730);
  });
});

describe('planDeviceNotifications', () => {
  const now = at('2031-01-15T06:00:00Z'); // 07:00 local, before 09:00
  it('plans a daily rule for today and the next 7 days at 09:00 local', () => {
    const plan = planDeviceNotifications([rule()], now, TZ, none);
    expect(plan).toHaveLength(8);
    expect(plan[0]).toMatchObject({
      localDate: '2031-01-15',
      at: at('2031-01-15T08:00:00Z'),
      title: "Log last night's sleep",
      link: '/wellness#log-sleep',
    });
    expect(plan.at(-1)!.localDate).toBe('2031-01-22');
  });
  it('leaves today out once its time has passed, and stays at 09:00 local across the clock change', () => {
    const plan = planDeviceNotifications(
      [rule()],
      at('2031-03-28T09:00:00Z'),
      TZ,
      none,
    ); // 10:00 CET
    expect(plan[0]!.localDate).toBe('2031-03-29');
    const byDate = Object.fromEntries(
      plan.map((p) => [p.localDate, p.at.toISOString()]),
    );
    expect(byDate['2031-03-29']).toBe('2031-03-29T08:00:00.000Z'); // CET
    expect(byDate['2031-03-30']).toBe('2031-03-30T07:00:00.000Z'); // CEST
  });
  it('a weekly rule plans only its day', () => {
    const plan = planDeviceNotifications(
      [rule({ daysOfWeek: [3], timeOfDay: '19:00' })],
      now,
      TZ,
      none,
    );
    expect(plan.map((p) => p.localDate)).toEqual(['2031-01-15', '2031-01-22']); // Wednesdays
  });
  it('a one-off rule plans its date only, and nothing once it is past', () => {
    const once = rule({ onceDate: '2031-01-18', timeOfDay: '18:00' });
    expect(
      planDeviceNotifications([once], now, TZ, none).map((p) => p.localDate),
    ).toEqual(['2031-01-18']);
    expect(
      planDeviceNotifications([once], at('2031-01-19T00:00:00Z'), TZ, none),
    ).toEqual([]);
  });
  it('ignores paused rules and rules that are not for the phone', () => {
    expect(
      planDeviceNotifications([rule({ enabled: false })], now, TZ, none),
    ).toEqual([]);
    expect(
      planDeviceNotifications(
        [rule({ channels: ['telegram'] })],
        now,
        TZ,
        none,
      ),
    ).toEqual([]);
    expect(
      planDeviceNotifications(
        [rule({ channels: ['telegram', 'device'] })],
        now,
        TZ,
        none,
      ),
    ).toHaveLength(8);
  });
  it('the skip rule drops today only, never a later day', () => {
    const sleep = rule({ skipIf: 'sleep_logged' });
    const done = planDeviceNotifications([sleep], now, TZ, {
      ...none,
      sleepLoggedToday: true,
    });
    expect(done[0]!.localDate).toBe('2031-01-16');
    expect(done).toHaveLength(7);
    const weight = rule({ skipIf: 'weight_logged' });
    expect(
      planDeviceNotifications([weight], now, TZ, {
        ...none,
        sleepLoggedToday: true,
      }),
    ).toHaveLength(8); // other fact
    expect(
      planDeviceNotifications([weight], now, TZ, {
        ...none,
        weightLoggedToday: true,
      }),
    ).toHaveLength(7);
  });
  it('is sorted by time, carries the message, and is capped', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      rule({
        id: `zz-${i}`,
        timeOfDay: `${String(8 + (i % 10)).padStart(2, '0')}:00`,
        message: 'm',
      }),
    );
    const plan = planDeviceNotifications(many, now, TZ, none);
    expect(plan).toHaveLength(60);
    for (let i = 1; i < plan.length; i++)
      expect(plan[i]!.at.getTime()).toBeGreaterThanOrEqual(
        plan[i - 1]!.at.getTime(),
      );
    expect(plan[0]!.body).toBe('m');
  });
  it('a re-plan gives the same ids for the same occurrences', () => {
    const a = planDeviceNotifications([rule()], now, TZ, none).map((p) => p.id);
    const b = planDeviceNotifications(
      [rule()],
      at('2031-01-15T06:30:00Z'),
      TZ,
      none,
    ).map((p) => p.id);
    expect(b).toEqual(a);
  });
});
