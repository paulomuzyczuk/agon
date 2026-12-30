// Illness log (MZY-647): the shared vocabulary and the small pure helpers the
// service, the replica views and the UI all use, so each fact lives once.
// A log, not a diagnosis.

export const ILLNESS_KINDS = [
  'cold',
  'flu',
  'covid',
  'stomach_bug',
  'other',
] as const;
export type IllnessKind = (typeof ILLNESS_KINDS)[number];

export const ILLNESS_KIND_LABELS: Record<IllnessKind, string> = {
  cold: 'Cold',
  flu: 'Flu',
  covid: 'Covid',
  stomach_bug: 'Stomach bug',
  other: 'Other',
};

export type IllnessStatus = 'active' | 'improving' | 'resolved';
export type IllnessTested = 'none' | 'negative' | 'positive';

/** Symptom chips offered in the form. Stored as open text, so this list may grow. */
export const COMMON_SYMPTOMS = [
  'sore throat',
  'cough',
  'congestion',
  'runny nose',
  'sneezing',
  'body aches',
  'headache',
  'fatigue',
  'chills',
  'nausea',
  'diarrhea',
  'loss of smell',
] as const;

export const MAX_SYMPTOMS = 20;

/** One illness with what the Health page and the home card show. */
export interface IllnessSummary {
  id: string;
  onsetDate: string;
  kind: IllnessKind;
  severity: number | null;
  status: IllnessStatus;
  resolvedDate: string | null;
  feverCMax: number | null;
  symptoms: string[];
  tested: IllnessTested;
  testType: string | null;
  notes: string | null;
}

const DAY_MS = 86_400_000;

/**
 * Whole days from `from` to `to` (both YYYY-MM-DD). The onset day is day 1 for
 * display (`illnessDayCount`), so "days since onset" is 0 on the onset day.
 */
export function daysBetweenDates(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

/** "Day 3" on the third calendar day of an illness (onset day = day 1); never below 1. */
export function illnessDayCount(onsetDate: string, today: string): number {
  return Math.max(daysBetweenDates(onsetDate, today), 0) + 1;
}

/** Days from onset to resolution (inclusive), or null while it is still going. */
export function illnessLengthDays(i: {
  onsetDate: string;
  resolvedDate: string | null;
}): number | null {
  return i.resolvedDate
    ? Math.max(daysBetweenDates(i.onsetDate, i.resolvedDate), 0) + 1
    : null;
}

/** Trim, drop empties and duplicates (case-insensitive), cap the count. */
export function cleanSymptoms(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const s = raw.trim().toLowerCase().slice(0, 60);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= MAX_SYMPTOMS) break;
  }
  return out;
}

/** The worse of two optional 1-10 severities (the "worst point" of an illness). */
export function peakSeverity(
  a: number | null | undefined,
  b: number | null | undefined,
): number | null {
  if (a == null) return b ?? null;
  if (b == null) return a;
  return Math.max(a, b);
}

/**
 * One plain sentence about an illness for Ask Agon and the consulting layer:
 * "flu since 2031-01-05 (day 3, improving): worst severity 6/10; fever up to
 * 38.5 °C; symptoms: cough, fatigue". Free-text notes are left out on purpose.
 */
export function illnessContextLine(i: IllnessSummary, today: string): string {
  const parts = [
    i.severity != null ? `worst severity ${i.severity}/10` : null,
    i.feverCMax != null ? `fever up to ${i.feverCMax.toFixed(1)} °C` : null,
    i.symptoms.length ? `symptoms: ${i.symptoms.join(', ')}` : null,
    i.tested !== 'none' ? `${i.tested} test` : null,
  ].filter(Boolean);
  const kind = ILLNESS_KIND_LABELS[i.kind].toLowerCase();
  const when =
    i.status === 'resolved'
      ? `${i.onsetDate} to ${i.resolvedDate ?? 'unknown'} (${illnessLengthDays(i) ?? '?'} days)`
      : `since ${i.onsetDate} (day ${illnessDayCount(i.onsetDate, today)}, ${i.status})`;
  return `${kind} ${when}${parts.length ? `: ${parts.join('; ')}` : ''}`;
}

/**
 * Why a check-in date cannot be used, or null when it can: it must be a real
 * YYYY-MM-DD date and not before the illness began (MZY-650).
 */
export function checkUpdateDate(
  date: string,
  onsetDate: string,
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return `Update date must be YYYY-MM-DD, got "${date}".`;
  }
  if (date < onsetDate) {
    return `Update date ${date} is before the illness began on ${onsetDate}.`;
  }
  return null;
}

/** Validates the update form's raw inputs: an optional 1-10 severity and the date. */
export function checkUpdateInput(
  severityRaw: string,
  date: string,
  onsetDate: string,
): { severity?: number; error?: string } {
  const severity = severityRaw ? Number(severityRaw) : undefined;
  if (
    severity != null &&
    (Number.isNaN(severity) || severity < 1 || severity > 10)
  ) {
    return { error: 'Severity must be between 1 and 10.' };
  }
  const dateError = checkUpdateDate(date, onsetDate);
  return dateError ? { error: dateError } : { severity };
}
