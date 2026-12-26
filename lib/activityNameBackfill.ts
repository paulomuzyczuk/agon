import { defaultActivityName, normalizeActivityName } from './activityName';
import type { NamedActivityType } from './activityName';
import {
  suggestIntensity,
  type EffortData,
  type IntensityContext,
} from './activityIntensity';

// MZY-509: names for the runs and rides saved before MZY-507 added `name`.
// Pure half of scripts/backfill-activity-names.ts (unit-tested): the name
// generator, the review-CSV format, and the CLI args.

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export interface BackfillCandidate {
  type: NamedActivityType;
  id: string;
  /** YYYY-MM-DD (the row's `date`). */
  date: string;
  /** Epoch ms of the start; null when the row has none (weekday only). */
  startedAtMs: number | null;
  distanceKm: number;
  /** Recorded effort the intensity label is derived from. */
  effort?: EffortData;
}

/** Weekday of a YYYY-MM-DD date (calendar arithmetic, no time zone). */
function weekdayOf(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()]!;
}

/** "Morning Run" → "Run" etc.: the type label with the part of day stripped. */
function partOfDay(c: BackfillCandidate, timeZone: string): string {
  if (c.startedAtMs == null) return '';
  return defaultActivityName(c.type, c.startedAtMs, timeZone).split(' ')[0]!;
}

const TYPE_LABEL: Record<NamedActivityType, string> = {
  run: 'Run',
  ride: 'Ride',
};

/** Distance class: what kind of outing this was, for the title's core. */
function core(c: BackfillCandidate, pod: string): string {
  const label = TYPE_LABEL[c.type];
  const km = c.distanceKm;
  if (c.type === 'run' && km >= 21 && km < 22.5) return 'Half Marathon Run';
  if (c.type === 'run' && km >= 15) return 'Long Run';
  if (c.type === 'ride' && km >= 30) return 'Long Ride';
  const size = km < 3 ? (c.type === 'ride' ? 'Quick ' : 'Short ') : '';
  return `${pod} ${size}${label}`.trim();
}

const NO_EFFORT: EffortData = {
  avgHr: null,
  perceivedEffort: null,
  speedKmh: null,
};

/**
 * "Easy Tuesday Evening Ride" — intensity (from the recorded effort, when
 * `intensity` is given), weekday, part of day (athlete-local) and a size word
 * for short/long outings. No distance: the activity page already shows it.
 * Deterministic.
 */
export function suggestBackfillName(
  c: BackfillCandidate,
  timeZone: string,
  intensity?: IntensityContext,
): string {
  const label = intensity
    ? suggestIntensity(c.effort ?? NO_EFFORT, intensity)
    : '';
  const pod = partOfDay(c, timeZone);
  return [label, weekdayOf(c.date), core(c, pod)].filter(Boolean).join(' ');
}

/**
 * Every earlier generated form of a title for this activity, so a refresh can
 * recognise a title nobody edited: the Save form's "Afternoon Run", and the
 * backfill's "Tuesday Evening Ride · 7.8 km" / "… · Easy · 7.8 km".
 */
export function previousTitleForms(
  c: BackfillCandidate,
  timeZone: string,
  intensity: IntensityContext,
): string[] {
  const km = `${c.distanceKm.toFixed(1)} km`;
  const base = `${weekdayOf(c.date)} ${core(c, partOfDay(c, timeZone))}`;
  const label = suggestIntensity(c.effort ?? NO_EFFORT, intensity);
  const forms = [`${base} · ${km}`, `${base} · ${label} · ${km}`];
  if (c.startedAtMs != null) {
    forms.push(defaultActivityName(c.type, c.startedAtMs, timeZone));
  }
  return forms;
}

// ---- review CSV ----------------------------------------------------------

export interface BackfillRow {
  type: NamedActivityType;
  id: string;
  date: string;
  km: number;
  name: string;
}

const CSV_HEADER = 'type,id,date,km,name';

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toBackfillCsv(rows: BackfillRow[]): string {
  const lines = rows.map((r) =>
    [r.type, r.id, r.date, r.km, r.name].map(csvCell).join(','),
  );
  return [CSV_HEADER, ...lines].join('\n') + '\n';
}

/** Split one CSV line, honouring double-quoted cells with "" escapes. */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted && ch === '"' && line[i + 1] === '"') {
      cur += '"';
      i++;
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

/** An id/name pair per data row; blank names are dropped (left unnamed). */
export function parseBackfillCsv(text: string): Array<{
  type: NamedActivityType;
  id: string;
  name: string;
}> {
  const [header, ...lines] = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (header?.trim() !== CSV_HEADER) {
    throw new Error(`CSV must start with the header "${CSV_HEADER}"`);
  }
  const out: Array<{ type: NamedActivityType; id: string; name: string }> = [];
  for (const line of lines) {
    const [type, id, , , rawName] = splitCsvLine(line);
    if (type !== 'run' && type !== 'ride') {
      throw new Error(`bad type '${type}' in row: ${line}`);
    }
    const name = normalizeActivityName(rawName);
    if (id && name) out.push({ type, id, name });
  }
  return out;
}

// ---- CLI args --------------------------------------------------------------

export interface BackfillArgs {
  write: boolean;
  /** Write the proposals to this CSV for review. */
  csvOut?: string;
  /** Apply names from this (reviewed/edited) CSV instead of generating. */
  applyCsv?: string;
  /** Rewrite generated titles that lack an intensity (MZY-516). */
  refresh: boolean;
}

const FLAG_KEYS = new Set(['write', 'csv', 'apply-csv', 'refresh']);

export function parseBackfillArgs(argv: string[]): BackfillArgs {
  const args: BackfillArgs = { write: false, refresh: false };
  for (const arg of argv) {
    const [key, value] = arg.replace(/^--/, '').split(/=(.*)/s);
    if (!arg.startsWith('--') || !FLAG_KEYS.has(key!)) {
      throw new Error(`unknown argument '${arg}'`);
    }
    if (key === 'write') args.write = true;
    if (key === 'refresh') args.refresh = true;
    if (key === 'csv') args.csvOut = value;
    if (key === 'apply-csv') args.applyCsv = value;
  }
  checkBackfillArgs(args);
  return args;
}

function checkBackfillArgs(args: BackfillArgs): void {
  if (args.refresh && (args.csvOut || args.applyCsv)) {
    throw new Error('--refresh cannot be combined with --csv/--apply-csv');
  }
  if (args.csvOut === '' || args.applyCsv === '') {
    throw new Error('--csv/--apply-csv need a file path');
  }
}
