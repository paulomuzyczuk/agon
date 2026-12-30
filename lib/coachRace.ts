import { clip, type ContextBlock } from './ask';
import { daysBetween, phaseOn, type GoalRace } from './goalRace';

// What Leonidas is told about the goal races (MZY-670), and the two rules the server
// applies to a plan proposal because of them. Structured fields only: the name (the
// athlete's own short label, clipped), date, start clock and zone, distance, priority,
// phase and days to go. Never the goal time, the location or any free text.

/** A race as the proposal rules need it. */
export interface RaceGuard {
  plannedSessionId: string;
  name: string;
  date: string;
  priority: GoalRace['priority'];
}

/** How many races are shown: the next two are enough to plan around. */
export const COACH_RACES_SHOWN = 2;

export function toRaceGuard(r: GoalRace): RaceGuard {
  return {
    plannedSessionId: r.plannedSessionId,
    name: r.name,
    date: r.date,
    priority: r.priority,
  };
}

export function raceBlock(
  today: string,
  races: GoalRace[],
): ContextBlock | null {
  const lines = races
    .filter((r) => r.status === 'upcoming' && r.date >= today)
    .slice(0, COACH_RACES_SHOWN)
    .map((r) => {
      const timing = {
        date: r.date,
        startTime: r.startTime ?? '00:00',
        timeZone: r.timeZone,
      };
      const start = r.startTime
        ? `${r.startTime} ${r.timeZone}`
        : 'start not set';
      return [
        clip(r.name, 60),
        r.date,
        start,
        `${r.distanceKm} km`,
        `priority ${r.priority}`,
        phaseOn(today, timing, r.priority).replace('_', ' '),
        `${daysBetween(today, r.date)} days to go`,
      ].join(' | ');
    });
  if (lines.length === 0) return null;
  return {
    title:
      'goal races (the plan is built around them; do not propose changing a race or loading a taper)',
    text: `Columns: name | date | start (local) | distance | priority | phase | days\n${lines.join('\n')}`,
  };
}

/** Why a proposal naming this session must be refused, or null. A race is the athlete's to change. */
export function raceRefusal(
  plannedSessionId: string,
  races: RaceGuard[],
): string | null {
  const race = races.find((r) => r.plannedSessionId === plannedSessionId);
  return race
    ? `session is the race ${race.name}; only you change a race`
    : null;
}

/** A server-written note when a change lands in a race's final week (7 days before through race day). */
export function raceWeekNote(
  newDate: string,
  races: RaceGuard[],
): string | null {
  const race = races.find((r) => {
    const d = daysBetween(newDate, r.date);
    return d >= 0 && d <= 7;
  });
  return race
    ? `This lands in the final week before ${race.name} (${race.date}); check it against the taper.`
    : null;
}
