import { buildHomeRace, raceNote } from '@/lib/homeRace';
import { JEREZ, SERGIPE } from '../fixtures/goalRace';

// The Home countdown (MZY-670). Pure.

const note = (today: string, race = JEREZ) => {
  const r = buildHomeRace(today, race);
  return r ? raceNote(r) : null;
};

describe('buildHomeRace', () => {
  it('is null once the race is past, and on race day it is still there', () => {
    expect(buildHomeRace('2027-04-19', JEREZ)).toBeNull();
    expect(buildHomeRace('2027-04-18', JEREZ)?.phase).toBe('race_day');
  });

  it('counts days across the DST change (2027-03-28) without losing one', () => {
    expect(buildHomeRace('2027-03-27', JEREZ)?.daysToGo).toBe(22);
    expect(buildHomeRace('2027-03-28', JEREZ)?.daysToGo).toBe(21);
    expect(buildHomeRace('2027-03-29', JEREZ)?.daysToGo).toBe(20);
  });

  it('knows when the taper starts: 21 days out for an A-race, and not at all once it has', () => {
    expect(buildHomeRace('2027-03-20', JEREZ)?.taperInDays).toBe(8); // 29 days out
    expect(buildHomeRace('2027-03-28', JEREZ)?.taperInDays).toBeNull(); // 21 days out: it has started
  });
});

describe('raceNote by phase', () => {
  it('build: the days to the taper', () => {
    const n = note('2027-03-20');
    expect(n?.title).toBe('Fictional City Marathon in 29 days');
    expect(n?.lines).toEqual(['Build. The taper starts in 8 days.']);
  });

  it('taper: the days to race week, no loading yet', () => {
    const n = note('2027-04-01'); // 17 days out
    expect(n?.lines).toEqual(['Taper. Race week starts in 10 days.']);
  });

  it('race week: the start in the race clock and the loading days still ahead', () => {
    const n = note('2027-04-14'); // 4 days out; loading is Thu 15, Fri 16, Sat 17
    expect(n?.lines[0]).toBe('Race week.');
    expect(n?.lines[1]).toBe('Start Sun 2027-04-18, 08:00 in Madrid.');
    expect(n?.lines[2]).toBe(
      'Load: Thu 8 g/kg, Fri 10 g/kg, Sat 10 g/kg carbohydrate.',
    );
    expect(n?.lines).toHaveLength(3); // the race-morning meals wait until the day before
  });

  it('the day before: loading is down to its last day and the race-morning meals appear in Jerez time', () => {
    const n = note('2027-04-17');
    expect(n?.lines[2]).toBe('Load: Sat 10 g/kg carbohydrate.');
    expect(n?.lines[3]).toBe(
      'Race morning: 04:00 (2 g/kg), 06:00 (1 g/kg), 07:00 (0.5 g/kg), Madrid time.',
    );
  });

  it('race day: today, with the morning meals', () => {
    const n = note('2027-04-18');
    expect(n?.title).toBe('Fictional City Marathon: today');
    expect(n?.lines[0]).toBe('Race day.');
    expect(n?.lines.some((l) => l.startsWith('Race morning: 04:00'))).toBe(
      true,
    );
    expect(n?.lines.some((l) => l.startsWith('Load:'))).toBe(false);
  });

  it('the 23:30 ultra: meals at 19:30, 21:30 and 22:30 in Maceio time, on the evening before the dawn finish', () => {
    const n = note('2027-08-21', SERGIPE);
    expect(n?.lines.find((l) => l.startsWith('Race morning'))).toBe(
      'Race morning: 19:30 (2 g/kg), 21:30 (1 g/kg), 22:30 (0.5 g/kg), Maceio time.',
    );
    expect(n?.lines).toContain('Start Sat 2027-08-21, 23:30 in Maceio.');
  });

  it('says so when the start time is not set, and shows no meals', () => {
    const r = buildHomeRace('2027-04-17', {
      ...JEREZ,
      startTime: null,
      startInstant: null,
    });
    expect(r?.morning).toEqual([]);
    expect(raceNote(r!).lines).toContain(
      'Start Sun 2027-04-18, start time not set.',
    );
  });

  it('uses the singular for one day', () => {
    expect(note('2027-04-17')?.title).toBe('Fictional City Marathon in 1 day');
  });
});
