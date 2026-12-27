import { plannedFor } from '@/lib/lifting/planned';
import { expiredRoutineIds, physioDueToday } from '@/lib/lifting/history';

describe('plannedFor', () => {
  const planned = [
    { id: 'p1', sessionType: 'gymB' },
    { id: 'p2', sessionType: null },
  ];
  it('links a routine to its gym plan row only', () => {
    expect(plannedFor('B', planned)?.id).toBe('p1');
    expect(plannedFor('A', planned)).toBeNull();
    expect(plannedFor('physio', planned)).toBeNull();
  });
});

describe('physio schedule', () => {
  const physio = {
    id: 'ph',
    kind: 'physio',
    weekdays: [1, 3, 5],
    ends_on: '2027-04-18',
    active: true,
    deleted_at: null,
  };
  it('is due Mon/Wed/Fri up to and including the end date', () => {
    expect(physioDueToday([physio], '2027-01-04')?.id).toBe('ph'); // Monday
    expect(physioDueToday([physio], '2027-01-05')).toBeUndefined(); // Tuesday
    expect(physioDueToday([physio], '2027-04-16')?.id).toBe('ph'); // Friday before the marathon
    expect(physioDueToday([physio], '2027-04-19')).toBeUndefined(); // Monday after: over
    expect(
      physioDueToday([{ ...physio, active: false }], '2027-01-04'),
    ).toBeUndefined();
  });
  it('lists routines past their end date, once', () => {
    expect(expiredRoutineIds([physio], '2027-04-18')).toEqual([]);
    expect(expiredRoutineIds([physio], '2027-04-19')).toEqual(['ph']);
    expect(
      expiredRoutineIds([{ ...physio, active: false }], '2027-05-01'),
    ).toEqual([]);
    expect(
      expiredRoutineIds([{ ...physio, ends_on: null }], '2030-01-01'),
    ).toEqual([]);
  });
});
