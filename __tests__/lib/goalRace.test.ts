import {
  addDays,
  countdown,
  daysBetween,
  isWeighInExcluded,
  loadingWindow,
  phaseOn,
  raceMorningTimetable,
  raceStartInstant,
  weighInExclusionWindow,
  type RaceTiming,
} from '@/lib/goalRace';
import { athleteLocalToUtcISO } from '@/lib/time';

// Goal-race rules (MZY-670). Pure: fictional-free, the dates are the real races but
// carry no personal data. 2027-03-28 is the Europe DST change.

const JEREZ: RaceTiming = {
  date: '2027-04-18',
  startTime: '08:00',
  timeZone: 'Europe/Madrid',
};
const SERGIPE: RaceTiming = {
  date: '2027-08-21',
  startTime: '23:30',
  timeZone: 'America/Maceio',
};

describe('raceStartInstant', () => {
  it('reads a 23:30 start at UTC-3 as 02:30Z the next day', () => {
    expect(raceStartInstant(SERGIPE)).toBe('2027-08-22T02:30:00.000Z');
  });

  it('reads 08:00 in Madrid in summer time (UTC+2)', () => {
    expect(raceStartInstant(JEREZ)).toBe('2027-04-18T06:00:00.000Z');
  });

  it('names the zone and the value in the error', () => {
    expect(() =>
      raceStartInstant({ ...JEREZ, timeZone: 'Mars/Olympus' }),
    ).toThrow(/Mars\/Olympus/);
    expect(() => raceStartInstant({ ...JEREZ, startTime: '8am' })).toThrow(
      /8am/,
    );
  });
});

describe('phaseOn', () => {
  it.each([
    ['2027-03-27', 'build'], // 22 days out: one day before the A-race taper
    ['2027-03-28', 'taper'], // 21 days out, the DST change itself
    ['2027-04-10', 'taper'], // 8 days out
    ['2027-04-11', 'race_week'], // 7 days out
    ['2027-04-17', 'race_week'], // the day before
    ['2027-04-18', 'race_day'],
    ['2027-04-19', 'past'],
  ])('on %s a priority A race is in %s', (today, phase) => {
    expect(phaseOn(today, JEREZ, 'A')).toBe(phase);
  });

  it('tapers for less time as the priority drops', () => {
    expect(phaseOn('2027-04-01', JEREZ, 'A')).toBe('taper'); // 17 days
    expect(phaseOn('2027-04-01', JEREZ, 'B')).toBe('build'); // 17 days: past the B taper of 14
    expect(phaseOn('2027-04-04', JEREZ, 'B')).toBe('taper'); // 14 days, the edge
    expect(phaseOn('2027-04-04', JEREZ, 'C')).toBe('build'); // a C-race tapers for 7
  });

  it('counts the date, not the clock, for an overnight race', () => {
    // 23:30 on the 21st is still race day on the 21st, and past on the 22nd local date.
    expect(phaseOn('2027-08-21', SERGIPE, 'A')).toBe('race_day');
    expect(phaseOn('2027-08-22', SERGIPE, 'A')).toBe('past');
  });
});

describe('countdown', () => {
  it('counts calendar days across the DST change without losing one', () => {
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
    expect(daysBetween('2027-03-28', '2027-04-18')).toBe(21);
    expect(addDays('2027-03-27', 2)).toBe('2027-03-29');
  });

  it('measures the real time to the gun across the DST change: 47 h, not 48', () => {
    const race: RaceTiming = {
      date: '2027-03-29',
      startTime: '08:00',
      timeZone: 'Europe/Madrid',
    };
    // 2027-03-27 08:00 in Madrid is CET (UTC+1) = 07:00Z; the start is 06:00Z two local days later.
    const now = new Date('2027-03-27T07:00:00Z');
    expect(countdown('2027-03-27', now, race)).toEqual({
      daysToGo: 2,
      msToStart: 47 * 3_600_000,
    });
  });

  it('goes negative once the race has started', () => {
    const c = countdown(
      '2027-08-22',
      new Date('2027-08-22T03:30:00Z'),
      SERGIPE,
    );
    expect(c.msToStart).toBe(-3_600_000);
  });
});

describe('loading window and race morning', () => {
  it('loads on the three days before the start: 8, 10, 10 g/kg', () => {
    expect(loadingWindow(JEREZ)).toEqual([
      { date: '2027-04-15', carbsGPerKg: 8 },
      { date: '2027-04-16', carbsGPerKg: 10 },
      { date: '2027-04-17', carbsGPerKg: 10 },
    ]);
  });

  it('puts the marathon meals at 04:00, 06:00 and 07:00 in Jerez', () => {
    const t = raceMorningTimetable(JEREZ);
    expect(t.map((m) => m.localTime)).toEqual(['04:00', '06:00', '07:00']);
    expect(t.map((m) => m.localDate)).toEqual([
      '2027-04-18',
      '2027-04-18',
      '2027-04-18',
    ]);
    expect(t.map((m) => m.carbsGPerKg)).toEqual([2, 1, 0.5]);
  });

  it('puts the ultra meals at 19:30, 21:30 and 22:30 the evening before the dawn finish', () => {
    const t = raceMorningTimetable(SERGIPE);
    expect(t.map((m) => m.localTime)).toEqual(['19:30', '21:30', '22:30']);
    expect(t.every((m) => m.localDate === '2027-08-21')).toBe(true);
  });
});

describe('weigh-in exclusion', () => {
  it('covers the first loading day through three days after the race', () => {
    expect(weighInExclusionWindow(JEREZ)).toEqual({
      from: '2027-04-15',
      to: '2027-04-21',
    });
  });

  it('excludes inside the window, keeps the edges outside it', () => {
    const races = [JEREZ, SERGIPE];
    expect(isWeighInExcluded('2027-04-14', races)).toBe(false);
    expect(isWeighInExcluded('2027-04-15', races)).toBe(true);
    expect(isWeighInExcluded('2027-04-21', races)).toBe(true);
    expect(isWeighInExcluded('2027-04-22', races)).toBe(false);
    expect(isWeighInExcluded('2027-08-23', races)).toBe(true);
  });
});

describe('the calendar and the race agree on the instant', () => {
  it('an event written as 23:30 in the race zone is the same instant as the race start', () => {
    expect(athleteLocalToUtcISO('2027-08-21T23:30:00', 'America/Maceio')).toBe(
      raceStartInstant(SERGIPE),
    );
    // The old behaviour: the same wall clock in Berlin is five hours earlier in Sergipe.
    expect(
      athleteLocalToUtcISO('2027-08-21T23:30:00', 'Europe/Berlin'),
    ).not.toBe(raceStartInstant(SERGIPE));
  });
});
