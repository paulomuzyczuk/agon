// Readiness score, version v0 (MZY-636, MZY-615).
//
// PROVISIONAL AND NOT EVIDENCE-BASED. The owner asked for something running while
// the literature is being sourced (MZY-651), on 2026-12-28. The formula below is an
// engineering guess: nothing in the sports-science vault defines it, weights it or
// validates it, and the app says so wherever the number is shown. Replace the whole
// module when MZY-636 has a sourced formula; do not tune this one and start to trust it.
//
// What it does: compare last night's sleep, HRV and resting heart rate with the
// athlete's OWN last 28 days (the one idea the vault does support: individual
// baselines, not population norms), add the training form (TSB), and map the
// weighted result to 0-100. A missing input is left out and the weights are
// re-balanced; fewer than two inputs gives no score rather than a guess.
// Pure: no clock, no database.

export const READINESS_VERSION = 'v0';

export type ComponentKey = 'sleep' | 'hrv' | 'rhr' | 'form';

export interface DayValue {
  date: string;
  value: number;
}

export interface ReadinessInputs {
  /** YYYY-MM-DD, the athlete's local day. */
  today: string;
  /** Minutes asleep per night. */
  sleepMinutes: DayValue[];
  /** Overnight HRV (RMSSD, ms). */
  hrv: DayValue[];
  /** Resting heart rate (bpm). */
  restingHr: DayValue[];
  /** The newest training-stress-balance reading, or null. */
  tsb: DayValue | null;
}

export interface ReadinessComponent {
  key: ComponentKey;
  label: string;
  /** The value used (today's or the latest within the last 2 days). */
  value: number;
  /** The athlete's 28-day mean for it (null for form). */
  baseline: number | null;
  /** Standardised distance, positive = better than usual, clamped to +-2. */
  z: number;
  weight: number;
}

export type ReadinessBand = 'good' | 'fair' | 'low';

export interface Readiness {
  version: typeof READINESS_VERSION;
  /** 0-100, or null when there is not enough data. */
  score: number | null;
  band: ReadinessBand | null;
  components: ReadinessComponent[];
  /** Inputs that were left out, with the reason, for the "not enough data" text. */
  missing: string[];
}

const WINDOW_DAYS = 28;
const MIN_BASELINE_DAYS = 7;
const MAX_AGE_DAYS = 1; // a value from today or yesterday counts; older does not
const Z_LIMIT = 2;
/** Floor for the spread, as a share of the mean, so a very steady athlete's tiny noise is not read as a big change. */
const SD_FLOOR_SHARE = 0.04;
const TSB_PER_Z = 10;
const MIN_COMPONENTS = 2;

const WEIGHTS: Record<ComponentKey, number> = {
  hrv: 0.35,
  rhr: 0.25,
  sleep: 0.25,
  form: 0.15,
};
const LABELS: Record<ComponentKey, string> = {
  sleep: 'Sleep',
  hrv: 'HRV',
  rhr: 'Resting HR',
  form: 'Training form',
};

const DAY_MS = 86_400_000;
const dayNumber = (d: string) =>
  Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY_MS);
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

interface Stat {
  value: number;
  mean: number;
  sd: number;
}

function stat(
  series: DayValue[],
  today: string,
): Stat | 'no-recent' | 'no-baseline' {
  const t = dayNumber(today);
  const recent = series
    .filter(
      (p) => dayNumber(p.date) <= t && t - dayNumber(p.date) <= MAX_AGE_DAYS,
    )
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!recent) return 'no-recent';
  const base = series
    .filter(
      (p) =>
        dayNumber(p.date) < dayNumber(recent.date) &&
        t - dayNumber(p.date) <= WINDOW_DAYS,
    )
    .map((p) => p.value);
  if (base.length < MIN_BASELINE_DAYS) return 'no-baseline';
  const mean = base.reduce((s, v) => s + v, 0) / base.length;
  const variance =
    base.reduce((s, v) => s + (v - mean) ** 2, 0) / (base.length - 1);
  return {
    value: recent.value,
    mean,
    sd: Math.max(Math.sqrt(variance), Math.abs(mean) * SD_FLOOR_SHARE),
  };
}

function bandOf(score: number): ReadinessBand {
  if (score >= 65) return 'good';
  return score >= 40 ? 'fair' : 'low';
}

function fromSeries(
  key: Exclude<ComponentKey, 'form'>,
  series: DayValue[],
  today: string,
  higherIsBetter: boolean,
  components: ReadinessComponent[],
  missing: string[],
): void {
  const s = stat(series, today);
  if (s === 'no-recent')
    return void missing.push(
      `${LABELS[key]}: nothing logged in the last 2 days`,
    );
  if (s === 'no-baseline')
    return void missing.push(
      `${LABELS[key]}: fewer than ${MIN_BASELINE_DAYS} days to compare with`,
    );
  const raw = (s.value - s.mean) / s.sd;
  components.push({
    key,
    label: LABELS[key],
    value: s.value,
    baseline: s.mean,
    z: clamp(higherIsBetter ? raw : -raw, -Z_LIMIT, Z_LIMIT),
    weight: WEIGHTS[key],
  });
}

export function computeReadiness(input: ReadinessInputs): Readiness {
  const components: ReadinessComponent[] = [];
  const missing: string[] = [];
  fromSeries('hrv', input.hrv, input.today, true, components, missing);
  fromSeries('rhr', input.restingHr, input.today, false, components, missing);
  fromSeries(
    'sleep',
    input.sleepMinutes,
    input.today,
    true,
    components,
    missing,
  );
  const form = input.tsb;
  const formAge = form ? dayNumber(input.today) - dayNumber(form.date) : null;
  if (form && formAge !== null && formAge >= 0 && formAge <= MAX_AGE_DAYS) {
    components.push({
      key: 'form',
      label: LABELS.form,
      value: form.value,
      baseline: null,
      z: clamp(form.value / TSB_PER_Z, -Z_LIMIT, Z_LIMIT),
      weight: WEIGHTS.form,
    });
  } else {
    missing.push(`${LABELS.form}: no recent reading`);
  }
  if (components.length < MIN_COMPONENTS) {
    return {
      version: READINESS_VERSION,
      score: null,
      band: null,
      components,
      missing,
    };
  }
  const total = components.reduce((s, c) => s + c.weight, 0);
  const z = components.reduce((s, c) => s + c.weight * c.z, 0) / total;
  const score = Math.round(clamp(50 + (z * 50) / Z_LIMIT, 0, 100));
  return {
    version: READINESS_VERSION,
    score,
    band: bandOf(score),
    components,
    missing,
  };
}
