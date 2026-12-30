import { mdTable } from './curated';
import { readQuery } from './readonlyDb';
import {
  illnessContextLine,
  illnessDayCount,
  illnessLengthDays,
  type IllnessKind,
  type IllnessStatus,
  type IllnessSummary,
  type IllnessTested,
} from '../../lib/illness';

// Illness log for the MCP layer and Ask Agon (MZY-647), through the read-only
// pool. Explains a bad week of sleep, HRV, resting HR or load; a log, not advice.

interface Row {
  id: string;
  onset_date: string;
  kind: IllnessKind;
  severity: number | null;
  status: IllnessStatus;
  resolved_date: string | null;
  fever_c_max: string | null;
  symptoms: string[];
  tested: IllnessTested;
  test_type: string | null;
  notes: string | null;
}

async function loadIllnesses(days: number): Promise<IllnessSummary[]> {
  const rows = await readQuery<Row>(
    `SELECT id, to_char(onset_date,'YYYY-MM-DD') AS onset_date, kind, severity, status,
            to_char(resolved_date,'YYYY-MM-DD') AS resolved_date, fever_c_max, symptoms,
            tested, test_type, notes
       FROM public.illnesses
      WHERE deleted_at IS NULL
        AND (status <> 'resolved' OR COALESCE(resolved_date, onset_date) >= current_date - $1::int)
      ORDER BY onset_date DESC, created_at DESC`,
    [Math.min(Math.max(Math.floor(days), 1), 3650)],
  );
  return rows.map((r) => ({
    id: r.id,
    onsetDate: r.onset_date,
    kind: r.kind,
    severity: r.severity,
    status: r.status,
    resolvedDate: r.resolved_date,
    feverCMax: r.fever_c_max == null ? null : Number(r.fever_c_max),
    symptoms: r.symptoms ?? [],
    tested: r.tested,
    testType: r.test_type,
    notes: r.notes,
  }));
}

const today = (date?: string) => date ?? new Date().toISOString().slice(0, 10);

/** Illnesses (active first, then resolved within `days`) as a table, for the MCP tool. */
export async function illnessLog(days = 180, date?: string): Promise<string> {
  const now = today(date);
  const all = await loadIllnesses(days);
  if (all.length === 0) return '_no illnesses logged in this period_';
  return mdTable(
    [
      'onset',
      'kind',
      'status',
      'day / length',
      'worst severity',
      'fever max °C',
      'symptoms',
      'test',
    ],
    all.map((i) => [
      i.onsetDate,
      i.kind,
      i.status,
      i.status === 'resolved'
        ? `${illnessLengthDays(i) ?? '?'} days`
        : `day ${illnessDayCount(i.onsetDate, now)}`,
      i.severity,
      i.feverCMax,
      i.symptoms.join(', '),
      i.tested === 'none'
        ? null
        : `${i.tested}${i.testType ? ` (${i.testType})` : ''}`,
    ]),
  );
}

/**
 * The Ask Agon context: one line per illness active now or resolved in the last
 * 28 days ("flu since ... (day 3, improving)"), so a bad week can be explained.
 */
export async function illnessContext(date?: string): Promise<string> {
  const now = today(date);
  const recent = (await loadIllnesses(28)).filter((i) => i.onsetDate <= now);
  if (recent.length === 0)
    return 'No illness active or logged in the last 28 days.';
  return recent.map((i) => `- ${illnessContextLine(i, now)}`).join('\n');
}
