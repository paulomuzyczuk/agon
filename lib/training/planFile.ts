import { z } from 'zod';
import type { PlannedSessionSpec } from './trainingProgram';

// A training plan kept outside the repo as a gitignored JSON file (the plan is
// personal; docs/training-program.local.md is the same idea) and loaded into
// `planned_sessions` by scripts/seed-plan-file.ts (MZY-521). Pure half, unit-tested.

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PlanSessionSchema = z.object({
  date: DATE,
  kind: z.enum(['run', 'lift', 'rest', 'bike']),
  description: z.string().min(1),
  km: z.number().nonnegative().nullable().default(null),
  hrCap: z.number().int().positive().nullable().default(null),
  type: z.string().min(1).nullable().default(null),
  /** Fixed start time (HH:MM, athlete-local), e.g. a race start; null = the default for the kind. */
  start: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .default(null),
  startReason: z.string().min(1).nullable().default(null),
});

export const PlanFileSchema = z.object({
  sessions: z.array(PlanSessionSchema).min(1),
});
export type PlanSession = z.infer<typeof PlanSessionSchema>;

/** One session per (date, kind): that pair is the plan_key, so a duplicate is a bug. */
export function planKeyOf(date: string, kind: string): string {
  return `${date}:${kind}`;
}

/** File sessions as specs; block/week are stamped by the caller (needs the program anchor). */
export function toSpecs(
  sessions: PlanSession[],
  blockWeek: (dateISO: string) => { block: number | null; week: number | null },
): PlannedSessionSpec[] {
  const seen = new Set<string>();
  return sessions.map((s) => {
    const planKey = planKeyOf(s.date, s.kind);
    if (seen.has(planKey)) {
      throw new Error(
        `plan file: two ${s.kind} sessions on ${s.date} (plan_key ${planKey})`,
      );
    }
    seen.add(planKey);
    const { block, week } = blockWeek(s.date);
    return {
      planKey,
      dateISO: s.date,
      block,
      week,
      sessionKind: s.kind,
      description: s.description,
      targetDistanceKm: s.km,
      targetHrCap: s.hrCap,
      targetSessionType: s.type as PlannedSessionSpec['targetSessionType'],
    };
  });
}

const MS_PER_DAY = 86_400_000;

/** 1-based Monday-aligned week of `dateISO` counted from the week containing `firstISO`. */
export function planWeekNumber(dateISO: string, firstISO: string): number {
  const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const dow = (new Date(toMs(firstISO)).getUTCDay() + 6) % 7; // Mon=0
  const mondayMs = toMs(firstISO) - dow * MS_PER_DAY;
  return Math.floor((toMs(dateISO) - mondayMs) / (7 * MS_PER_DAY)) + 1;
}

export interface StoredPlanned {
  planKey: string | null;
  date: string;
  status: string;
}

/**
 * Stored rows on/after `fromISO` that the plan file no longer contains, and that
 * were not completed: they get retired (status 'skipped', which makes the next
 * calendar sync remove their events). Rows without a plan_key are hand-made and
 * never touched.
 */
export function staleKeys(
  stored: StoredPlanned[],
  fileKeys: Set<string>,
  fromISO: string,
): string[] {
  return stored
    .filter(
      (r) =>
        r.planKey !== null &&
        r.date >= fromISO &&
        r.status !== 'completed' &&
        r.status !== 'skipped' &&
        !fileKeys.has(r.planKey),
    )
    .map((r) => r.planKey!);
}
