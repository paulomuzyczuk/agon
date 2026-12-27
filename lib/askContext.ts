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
