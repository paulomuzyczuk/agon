import {
  RACE_WEEK_DAYS,
  TAPER_DAYS,
  addDays,
  loadingWindow,
  phaseOn,
  raceMorningTimetable,
  type GoalRace,
  type RacePhase,
} from './goalRace';

// The Home countdown to the next A-race (MZY-670): days to go, the phase, and in race
// week the rules that depend on the real start. Rule-based and pure; every sentence is
// tested. The athlete's own date comes in as `today`, never the server's clock.

export interface HomeRace {
  name: string;
  date: string;
  /** Local HH:MM, null while the session has no start time. */
  startTime: string | null;
  timeZone: string;
  distanceKm: number;
  daysToGo: number;
  phase: RacePhase;
  /** Loading days still to come (today included), with g/kg of carbohydrate. */
  loading: { date: string; carbsGPerKg: number }[];
  /** Race-morning meals in the race's own clock; empty until the day before. */
  morning: { localTime: string; hoursBefore: number; carbsGPerKg: number }[];
  /** Days until the taper starts; null once it has. */
  taperInDays: number | null;
}

export function buildHomeRace(today: string, race: GoalRace): HomeRace | null {
  const timing = race.startTime
    ? { date: race.date, startTime: race.startTime, timeZone: race.timeZone }
    : null;
  const phase = phaseOn(
    today,
    {
      date: race.date,
      startTime: race.startTime ?? '00:00',
      timeZone: race.timeZone,
    },
    race.priority,
  );
  if (phase === 'past') return null;
  const daysToGo = Math.round(
    (Date.parse(`${race.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      86_400_000,
  );
  const nearRace = daysToGo <= 1;
  return {
    name: race.name,
    date: race.date,
    startTime: race.startTime,
    timeZone: race.timeZone,
    distanceKm: race.distanceKm,
    daysToGo,
    phase,
    loading: timing ? loadingWindow(timing).filter((d) => d.date >= today) : [],
    morning:
      timing && nearRace
        ? raceMorningTimetable(timing).map((m) => ({
            localTime: m.localTime,
            hoursBefore: m.hoursBefore,
            carbsGPerKg: m.carbsGPerKg,
          }))
        : [],
    taperInDays:
      daysToGo > TAPER_DAYS[race.priority]
        ? daysToGo - TAPER_DAYS[race.priority]
        : null,
  };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekday = (d: string) =>
  WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()] as string;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "Europe/Madrid" -> "Madrid", "America/Maceio" -> "Maceio": the place, as the clock is read there. */
const place = (tz: string) => (tz.split('/').pop() ?? tz).replace(/_/g, ' ');

const PHASE_LABEL: Record<RacePhase, string> = {
  build: 'Build',
  taper: 'Taper',
  race_week: 'Race week',
  race_day: 'Race day',
  past: 'Past',
};

export interface RaceNote {
  title: string;
  /** One muted line each. */
  lines: string[];
}

function phaseLine(r: HomeRace): string {
  switch (r.phase) {
    case 'build':
      return r.taperInDays === null
        ? 'Build.'
        : `Build. The taper starts in ${plural(r.taperInDays, 'day')}.`;
    case 'taper':
      return `Taper. Race week starts in ${plural(r.daysToGo - RACE_WEEK_DAYS, 'day')}.`;
    default:
      return `${PHASE_LABEL[r.phase]}.`;
  }
}

function startLine(r: HomeRace): string {
  const when = r.startTime
    ? `${r.startTime} in ${place(r.timeZone)}`
    : 'start time not set';
  return `Start ${weekday(r.date)} ${r.date}, ${when}.`;
}

/** The note card text. The loading and race-morning lines appear only in race week and on race day. */
export function raceNote(r: HomeRace): RaceNote {
  const title =
    r.daysToGo === 0
      ? `${r.name}: today`
      : `${r.name} in ${plural(r.daysToGo, 'day')}`;
  const lines = [phaseLine(r)];
  if (r.phase === 'race_week' || r.phase === 'race_day') {
    lines.push(startLine(r));
    if (r.loading.length > 0)
      lines.push(
        `Load: ${r.loading.map((d) => `${weekday(d.date)} ${d.carbsGPerKg} g/kg`).join(', ')} carbohydrate.`,
      );
    if (r.morning.length > 0)
      lines.push(
        `Race morning: ${r.morning.map((m) => `${m.localTime} (${m.carbsGPerKg} g/kg)`).join(', ')}, ${place(r.timeZone)} time.`,
      );
  }
  return { title, lines };
}

/** Taper begins on this date, for a test or a label. */
export function taperStartDate(
  r: Pick<HomeRace, 'date'>,
  priority: keyof typeof TAPER_DAYS,
): string {
  return addDays(r.date, -TAPER_DAYS[priority]);
}
