import {
  raceBlock,
  raceRefusal,
  raceWeekNote,
  toRaceGuard,
} from '@/lib/coachRace';
import { formatCoachContext } from '@/lib/coachContext';
import { pickRaceRun, raceRunWindow } from '@/lib/goalRace';
import { JEREZ, SERGIPE } from '../fixtures/goalRace';

// What Leonidas sees of the races, and the server rules a race adds (MZY-670).

const base = {
  today: '2027-04-01',
  sessions: [],
  trainingLines: null,
  readiness: null,
  sleep: [],
  conditions: { illnesses: [], injuries: [] },
};

describe('raceBlock', () => {
  it('holds the next race as structured fields', () => {
    const b = raceBlock('2027-04-01', [JEREZ, SERGIPE]);
    expect(b?.text).toContain(
      'Fictional City Marathon | 2027-04-18 | 08:00 Europe/Madrid | 42.2 km | priority A | taper | 17 days to go',
    );
  });

  it('shows two races at most, skips a finished or past one, and is absent with none', () => {
    const third = { ...JEREZ, id: 'r3', name: 'Third', date: '2027-09-01' };
    expect(
      raceBlock('2027-04-01', [JEREZ, SERGIPE, third])?.text.match(
        /priority A/g,
      ),
    ).toHaveLength(2);
    expect(raceBlock('2027-04-19', [JEREZ])).toBeNull();
    expect(raceBlock('2027-04-01', [{ ...JEREZ, status: 'dns' }])).toBeNull();
  });

  it('carries nothing personal beyond the race: no goal time, no location, no ids', () => {
    const text = JSON.stringify(raceBlock('2027-04-01', [JEREZ]));
    expect(text).not.toContain('SECRET PLACE');
    expect(text).not.toContain('14400');
    expect(text).not.toContain('4:00:00');
    expect(text).not.toContain('r-jerez');
    expect(text).not.toContain('s-jerez');
  });

  it('clips a long name', () => {
    const b = raceBlock('2027-04-01', [{ ...JEREZ, name: 'x'.repeat(200) }]);
    expect(b?.text.split('\n')[1]?.split(' | ')[0]?.length).toBeLessThanOrEqual(
      60,
    );
  });

  it('sits right after the plan block in the context', () => {
    const titles = formatCoachContext({
      ...base,
      sessions: [],
      races: [JEREZ],
    }).map((b) => b.title);
    expect(titles[0]).toMatch(/^training plan/);
    expect(titles[1]).toMatch(/^goal races/);
  });
});

describe('proposal rules', () => {
  const guards = [JEREZ, SERGIPE].map(toRaceGuard);

  it('refuses a change to a race session, by name', () => {
    expect(raceRefusal('s-jerez', guards)).toMatch(
      /Fictional City Marathon.*only you change a race/,
    );
    expect(raceRefusal('s-other', guards)).toBeNull();
  });

  it('flags a move into a race final week, 7 days before through race day, not 8', () => {
    expect(raceWeekNote('2027-04-10', guards)).toBeNull(); // 8 days out
    expect(raceWeekNote('2027-04-11', guards)).toMatch(
      /final week before Fictional City Marathon/,
    );
    expect(raceWeekNote('2027-04-18', guards)).not.toBeNull();
    expect(raceWeekNote('2027-04-19', guards)).toBeNull();
  });
});

describe('pickRaceRun', () => {
  const run = (id: string, startedAt: string, distanceKm: number) => ({
    id,
    startedAt,
    distanceKm,
  });

  it('finds the overnight ultra by its start instant, though the run date is the next day in Berlin', () => {
    const r = pickRaceRun(SERGIPE, [
      run('night', '2027-08-22T02:31:10.000Z', 69.4),
      run('easy', '2027-08-21T17:00:00.000Z', 8),
    ]);
    expect(r?.id).toBe('night');
  });

  it('wants the distance within 15 percent and the start inside the window, the closest distance winning', () => {
    const { from, to } = raceRunWindow(JEREZ.startInstant!);
    expect(from).toBe('2027-04-18T03:00:00.000Z');
    expect(to).toBe('2027-04-18T12:00:00.000Z');
    expect(
      pickRaceRun(JEREZ, [run('short', '2027-04-18T06:00:00.000Z', 30)]),
    ).toBeNull(); // a DNF at 30 km
    expect(
      pickRaceRun(JEREZ, [run('early', '2027-04-18T02:59:00.000Z', 42.2)]),
    ).toBeNull();
    const two = pickRaceRun(JEREZ, [
      run('a', '2027-04-18T06:01:00.000Z', 43.5),
      run('b', '2027-04-18T06:02:00.000Z', 42.3),
    ]);
    expect(two?.id).toBe('b');
  });

  it('is null for a race with no start time', () => {
    expect(
      pickRaceRun({ ...JEREZ, startInstant: null }, [
        run('a', '2027-04-18T06:00:00.000Z', 42.2),
      ]),
    ).toBeNull();
  });
});
