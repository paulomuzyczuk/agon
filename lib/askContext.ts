import { SEMANTIC_CATALOG } from '@/lib/semanticCatalog.generated';

// Plain-language rendering of the context for Ask Agon (MZY-638).
//
// The curated queries return markdown tables, which suit a human reader but not a
// 7-8B model: in a wide table it loses which column a number belongs to (it read
// a steps count as a sleep figure and HRV as sleep efficiency). Here every table
// row becomes ONE self-describing line, `date: label value; label value`, with
// empty cells written as "not logged" so a gap is a statement, never silence.
// Pure functions only: the data comes from the MCP layer, unchanged.

const NO_DATA = 'not logged';

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());
}
const isSeparator = (line: string) =>
  /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(line.trim());

export interface TableOptions {
  /** Rows kept per table (newest first, as the queries order them). */
  maxRows?: number;
}

/** Every markdown table in `md` rendered as labelled lines; other text is kept. */
export function tablesToLines(md: string, opts: TableOptions = {}): string {
  const maxRows = opts.maxRows ?? 14;
  const lines = md.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const next = lines[i + 1];
    if (
      !line.trim().startsWith('|') ||
      next === undefined ||
      !isSeparator(next)
    ) {
      out.push(line);
      continue;
    }
    const header = cells(line);
    i += 2; // header + separator
    let n = 0;
    for (; i < lines.length && lines[i]!.trim().startsWith('|'); i++) {
      if (n++ >= maxRows) continue; // swallow the rest of this table
      const row = cells(lines[i]!);
      const parts = header
        .slice(1)
        .map((h, k) => `${h} ${row[k + 1] || NO_DATA}`);
      out.push(`- ${row[0] || NO_DATA}: ${parts.join('; ')}`);
    }
    i -= 1;
  }
  return out.join('\n').trim();
}

const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS,
  );

/**
 * Plain sentences about data that has gone quiet, from the freshness table
 * (`| table | latest date | rows |`). A table is "quiet" when its newest row is
 * 2 or more days before `today`; an empty table is stated as empty.
 */
export function freshnessNotes(freshnessMd: string, today: string): string {
  const notes: string[] = [];
  const lines = freshnessMd.split('\n').filter((l) => l.trim().startsWith('|'));
  for (const line of lines.slice(2)) {
    const [table, latest, rows] = cells(line);
    if (!table) continue;
    if (!latest) {
      notes.push(`${table}: no rows at all.`);
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(latest)) continue;
    const age = daysBetween(latest, today);
    // planned_sessions legitimately runs into the future
    if (age >= 2)
      notes.push(
        `${table}: newest entry is ${latest}, ${age} days old (${rows} rows).`,
      );
  }
  return notes.length
    ? notes.join('\n')
    : 'All tables have entries from the last 2 days.';
}

type CatalogModel = keyof typeof SEMANTIC_CATALOG;

function fmtValue(v: unknown, unit: string): string {
  const n =
    typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))
      ? Number(v)
      : v;
  const text =
    typeof n === 'number' ? String(Math.round(n * 10) / 10) : String(v);
  return unit ? `${text} ${unit}` : text;
}

/**
 * Rows of a dbt mart as labelled lines, with every label and unit taken from the
 * dbt YAML through the generated catalog (MZY-639), so Ask and the MCP tools name
 * a number exactly as the semantic layer does. The first catalog column leads the
 * line (the date); `null` is "not logged"; a day with nothing at all is one short
 * line. Rows are expected newest first.
 */
export function catalogLines(
  model: CatalogModel,
  rows: readonly object[],
  maxRows = 14,
): string {
  const cols = Object.entries(SEMANTIC_CATALOG[model].columns);
  const [leadKey] = cols[0]!;
  const shown = rows.slice(0, maxRows).map((r) => r as Record<string, unknown>);
  const isEmpty = (row: Record<string, unknown>) =>
    cols.slice(1).every(([key]) => row[key] === null || row[key] === undefined);
  // Days with nothing in them are listed once, apart: a small model that sees an
  // empty line between two real ones tends to attach a value to the wrong day.
  const lines = shown
    .filter((row) => !isEmpty(row))
    .map((row) => {
      const parts = cols.slice(1).map(([key, c]) => {
        const v = row[key];
        return `${c.label} ${v === null || v === undefined ? NO_DATA : fmtValue(v, c.unit)}`;
      });
      return `- ${String(row[leadKey])}: ${parts.join('; ')}`;
    });
  const none = shown.filter(isEmpty).map((row) => String(row[leadKey]));
  if (none.length) lines.push(`No data at all on: ${none.join(', ')}.`);
  return lines.join('\n');
}
