import {
  bestE1RMBefore,
  exerciseHistory,
  isoWeekday,
  lastSummary,
  weekStrip,
} from '@/lib/lifting/history';
import { loggedSession, replicaWith } from './fixtures';

describe('exercise history', () => {
  const tables = replicaWith([
    loggedSession('2031-01-07', 'Squat', [
      [100, 8, 8],
      [100, 8, 9],
    ]),
    loggedSession('2031-01-14', 'Squat', [
      [102.5, 6, 9],
      [102.5, 6, 9],
    ]),
    loggedSession('2031-01-14', 'Bench', [[60, 8]]),
    loggedSession('2031-01-21', 'Squat', [[105, 5]]), // not before 01-21
  ]);

  it('returns the most recent sessions before the date, newest first', () => {
    const h = exerciseHistory(tables, 'Squat', '2031-01-21');
    expect(h.map((s) => s.map((x) => x.weightKg))).toEqual([
      [102.5, 102.5],
      [100, 100],
    ]);
  });

  it('ignores other exercises, skipped exercises, warm-ups and tombstones', () => {
    const t = replicaWith([loggedSession('2031-01-07', 'Squat', [[100, 8]])]);
    const set = [...t.lifting_sets!.values()][0]!;
    t.lifting_sets!.set(set.id, { ...set, deleted_at: '2031-01-08T00:00:00Z' });
    expect(exerciseHistory(t, 'Squat', '2031-02-01')).toEqual([]);
    expect(exerciseHistory(tables, 'Row', '2031-02-01')).toEqual([]);
  });

  it('summarizes the last session at its working weight', () => {
    expect(lastSummary(exerciseHistory(tables, 'Squat', '2031-01-21'))).toBe(
      '102.5 kg · 6, 6',
    );
    expect(lastSummary([])).toBeNull();
  });

  it('finds the best e1RM before a date', () => {
    const best = bestE1RMBefore(tables, 'Squat', '2031-01-21')!;
    expect(best).toBeCloseTo(100 * (1 + 8 / 30), 5);
    expect(bestE1RMBefore(tables, 'Row', '2031-01-21')).toBeNull();
  });
});

describe('week strip', () => {
  const routines = [
    {
      id: 'r1',
      code: 'A',
      kind: 'lift',
      weekdays: [2],
      active: true,
      deleted_at: null,
    },
    {
      id: 'r2',
      code: 'B',
      kind: 'lift',
      weekdays: [4],
      active: true,
      deleted_at: null,
    },
    {
      id: 'r3',
      code: 'physio',
      kind: 'physio',
      weekdays: [1, 3, 5],
      active: true,
      deleted_at: null,
    },
  ];

  it('numbers weekdays 1=Monday..7=Sunday', () => {
    expect(isoWeekday('2031-01-13')).toBe(1);
    expect(isoWeekday('2031-01-19')).toBe(7);
  });

  it('marks done, today, upcoming and missed days of the lift routines only', () => {
    // Thursday 2031-01-16; Tuesday's A was logged? No: missed. Wednesday nothing.
    const t = replicaWith([], { lift_routines: routines });
    const strip = weekStrip(t, '2031-01-16');
    expect(strip.map((d) => [d.initial, d.code, d.state])).toEqual([
      ['M', null, 'none'],
      ['T', 'A', 'missed'],
      ['W', null, 'none'],
      ['T', 'B', 'today'],
      ['F', null, 'none'],
      ['S', null, 'none'],
      ['S', null, 'none'],
    ]);
    const logged = replicaWith(
      [loggedSession('2031-01-14', 'Press', [[40, 8]])],
      { lift_routines: routines },
    );
    expect(weekStrip(logged, '2031-01-16')[1]!.state).toBe('done');
  });

  it('ticks only finished app workouts: one still in progress does not count as a done day (MZY-623)', () => {
    const t = replicaWith([], {
      lift_routines: routines,
      lifting_sessions: [
        {
          id: 's1',
          date: '2031-01-14',
          source: 'app',
          ended_at: null,
          created_at: '2031-01-14T20:00:00Z',
          deleted_at: null,
        },
        {
          id: 's2',
          date: '2031-01-15',
          source: 'app',
          ended_at: '2031-01-15T21:00:00Z',
          created_at: '2031-01-15T20:00:00Z',
          deleted_at: null,
        },
        {
          id: 's3',
          date: '2031-01-13',
          source: 'telegram',
          ended_at: null,
          created_at: '2031-01-13T20:00:00Z',
          deleted_at: null,
        },
      ],
    });
    const strip = weekStrip(t, '2031-01-16');
    expect(strip.find((d) => d.date === '2031-01-14')!.state).not.toBe('done'); // in progress
    expect(strip.find((d) => d.date === '2031-01-15')!.state).toBe('done'); // finished
    expect(strip.find((d) => d.date === '2031-01-13')!.state).toBe('done'); // Telegram logs have no end time
  });
});
