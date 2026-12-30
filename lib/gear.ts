// Gear domain: categories, the deterministic local-id rule, and the athlete's
// device timeline. All pure (no DB) so it's shared + unit-testable. The DB
// operations live in services/gear.ts.

export type GearCategory =
  'shoe' | 'hrm' | 'watch' | 'wristband' | 'bike' | 'other';

export interface GearSpec {
  gear_id: string;
  name: string;
  brand: string | null;
  category: GearCategory;
  /**
   * Wheel circumference (mm) — bike-only, needed to derive speed/distance from
   * a BLE CSC speed sensor's raw wheel-revolution count (lib/bluetoothCycling.ts
   * computeWheelSpeedKmh; see MZY-168). Undefined for every non-bike category
   * and for a bike with no known-good measured circumference yet.
   */
  wheelCircumferenceMm?: number;
}

/**
 * Deterministic local id for gear Strava has no id for (HRMs, watches, or a shoe
 * logged by voice note): 'local:<slug>'. Stable — the same name always yields
 * the same id, guaranteeing one id per physical item. Throws on a name that
 * slugs to nothing.
 */
export function localGearId(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics (Í -> I, etc.)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-') // non-alphanumeric runs -> single hyphen
    .replace(/^-+|-+$/g, ''); // trim leading/trailing hyphens
  if (!slug) {
    throw new Error(`localGearId: name '${name}' has no slug-able characters`);
  }
  return `local:${slug}`;
}

// ── Heart-rate monitor timeline (athlete config) ──────────────────────────────
// Each run's HRM is inferred from its date: the H9 until end of June 2026, the
// Garmin HRM 200 from July 2026 on. (The H9↔Samsung sync was unreliable, so this
// records the device WORN, independent of whether HR data reached Strava.)
export const POLAR_H9: GearSpec = {
  gear_id: 'local:polar-h9',
  name: 'Polar H9',
  brand: 'Polar',
  category: 'hrm',
};

export const GARMIN_HRM_200: GearSpec = {
  gear_id: 'local:garmin-hrm-200',
  name: 'Garmin HRM 200',
  brand: 'Garmin',
  category: 'hrm',
};

// ── Bike (athlete config) ─────────────────────────────────────────────────────
// Single current bike, not a timeline: unlike the HRM history above (two real
// straps worn across different date ranges), the athlete has owned exactly one
// bike since rides were first tracked (2026-09-10) — a per-date lookup table
// would model a scenario that doesn't exist yet. A second bike later just adds
// a segment list here, mirroring HRM_TIMELINE, rather than a rewrite.
export const MERIDA_SILEX_400: GearSpec = {
  gear_id: 'local:merida-silex-400',
  name: 'Merida Silex 400',
  brand: 'Merida',
  category: 'bike',
  wheelCircumferenceMm: 2242,
};

interface HrmSegment {
  from: string; // inclusive YYYY-MM-DD
  to: string | null; // inclusive YYYY-MM-DD, or null = open-ended
  gear: GearSpec;
}

const HRM_TIMELINE: HrmSegment[] = [
  { from: '0000-01-01', to: '2026-06-30', gear: POLAR_H9 },
  { from: '2026-07-01', to: null, gear: GARMIN_HRM_200 },
];

/** The HRM worn on a given run date, or null if outside every segment. */
export function hrmForDate(dateISO: string): GearSpec | null {
  for (const seg of HRM_TIMELINE) {
    if (dateISO >= seg.from && (seg.to === null || dateISO <= seg.to)) {
      return seg.gear;
    }
  }
  return null;
}

/**
 * The HRM to attribute to a run. The date timeline only applies when the run
 * actually has heart-rate data — if HR is absent (the strap wasn't worn, or its
 * data never reached Strava), we assume the run was done WITHOUT an HRM and link
 * none. `avgHr` is the run's average_heartrate (null when no HR was recorded).
 */
export function hrmForRun(
  avgHr: number | null,
  dateISO: string,
): GearSpec | null {
  return avgHr != null ? hrmForDate(dateISO) : null;
}

/** Non-Strava gear seeded into the catalog by scripts/seed-gear.ts. */
export const SEED_GEAR: GearSpec[] = [
  POLAR_H9,
  GARMIN_HRM_200,
  MERIDA_SILEX_400,
];

// ── Gear page (MZY-689): wear and grouping ───────────────────────────────────
// Pure: the Gear page draws a card per item, grouped by category, with a wear bar under
// each shoe. Nothing here reads the database; services/marts/gear.ts resolves the limit.

/** A shoe is shown against this distance unless its own `replace_after_km` says otherwise (owner, 2026-12-30). */
export const DEFAULT_SHOE_REPLACE_KM = 700;

/** The bar turns from accent to alert at this fraction of the limit. */
export const WEAR_SOON_FRACTION = 0.9;

/**
 * The distance this item is replaced at, or null for gear with no wear bar (bikes have
 * maintenance tasks, sensors do not wear). A stored value wins; a shoe without one gets the default.
 */
export function wearLimitKm(
  category: string,
  stored: number | null,
): number | null {
  if (category !== 'shoe') return null;
  return stored !== null && stored > 0 ? stored : DEFAULT_SHOE_REPLACE_KM;
}

export type WearState = 'ok' | 'soon' | 'over';

export interface Wear {
  /** Whole percent of the limit, not capped (112 means 12 percent past it). */
  percent: number;
  /** Bar fill, 0 to 100. */
  fillPercent: number;
  state: WearState;
}

/** Km against the limit. A null distance counts as none; a limit of 0 or less has no wear. */
export function wearOf(
  totalKm: number | null,
  limitKm: number | null,
): Wear | null {
  if (limitKm === null || limitKm <= 0) return null;
  const fraction = (totalKm ?? 0) / limitKm;
  return {
    percent: Math.round(fraction * 100),
    fillPercent: Math.min(100, fraction * 100),
    state:
      fraction >= 1 ? 'over' : fraction >= WEAR_SOON_FRACTION ? 'soon' : 'ok',
  };
}

export const CATEGORY_LABEL: Record<string, string> = {
  shoe: 'Shoe',
  bike: 'Bike',
  hrm: 'HRM',
  watch: 'Watch',
  wristband: 'Wristband',
  other: 'Other',
};

export type GearGroupKey = 'shoes' | 'bikes' | 'sensors' | 'other';

const GROUP_OF: Record<string, GearGroupKey> = {
  shoe: 'shoes',
  bike: 'bikes',
  hrm: 'sensors',
  watch: 'sensors',
  wristband: 'sensors',
  other: 'other',
};

const GROUPS: { key: GearGroupKey; label: string }[] = [
  { key: 'shoes', label: 'Shoes' },
  { key: 'bikes', label: 'Bikes' },
  { key: 'sensors', label: 'Sensors' },
  { key: 'other', label: 'Other' },
];

export interface GearGroup<T> {
  key: GearGroupKey;
  label: string;
  items: T[];
}

/**
 * Active gear in category groups (empty groups left out, items keep their order), and the retired
 * ones apart: retired gear is not mixed into the live list.
 */
export function groupGear<T extends { category: string; retired: boolean }>(
  gear: T[],
): { groups: GearGroup<T>[]; retired: T[] } {
  const live = gear.filter((g) => !g.retired);
  const groups = GROUPS.map((g) => ({
    ...g,
    items: live.filter((i) => (GROUP_OF[i.category] ?? 'other') === g.key),
  })).filter((g) => g.items.length > 0);
  return { groups, retired: gear.filter((g) => g.retired) };
}

/** "Brooks" for a branded shoe or bike, "Garmin HRM" for a branded sensor, the category word when there is no brand. */
export function gearMeta(
  category: string,
  brand: string | null,
  activityCount: number,
): string {
  const label = CATEGORY_LABEL[category] ?? category;
  const what = !brand
    ? label
    : category === 'shoe' || category === 'bike'
      ? brand
      : `${brand} ${label}`;
  return `${what} · ${activityCount} ${activityCount === 1 ? 'activity' : 'activities'}`;
}
