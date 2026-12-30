import type { GoalRace } from '@/lib/goalRace';

// Fictional race fixtures (MZY-670): the dates are the real 2027 ones, which carry no personal data.
export const JEREZ: GoalRace = {
  id: 'r-jerez',
  slug: 'zz-jerez',
  name: 'Fictional City Marathon',
  kind: 'marathon',
  priority: 'A',
  location: 'SECRET PLACE',
  timeZone: 'Europe/Madrid',
  distanceKm: 42.2,
  goalTimeS: 14400,
  status: 'upcoming',
  plannedSessionId: 's-jerez',
  date: '2027-04-18',
  startTime: '08:00',
  startInstant: '2027-04-18T06:00:00.000Z',
  resultRunId: null,
  resultTimeS: null,
};

export const SERGIPE: GoalRace = {
  ...JEREZ,
  id: 'r-sergipe',
  slug: 'zz-sergipe',
  name: 'Fictional Night Ultra 70 km',
  kind: 'ultra',
  timeZone: 'America/Maceio',
  distanceKm: 70,
  goalTimeS: 39600,
  plannedSessionId: 's-sergipe',
  date: '2027-08-21',
  startTime: '23:30',
  startInstant: '2027-08-22T02:30:00.000Z',
};
