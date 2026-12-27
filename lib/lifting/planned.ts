// Which planned_sessions row a workout belongs to (MZY-529). The plan's lift
// types are gymA/gymB/gymC for routines A/B/C (lib/training/trainingProgram.ts);
// starting a routine on its planned day links the session to that plan row, so
// the calendar reconcile can tick the right event. Pure.

export interface PlannedLiftRef {
  id: string;
  sessionType: string | null;
}

/** The plan row for a routine code: its gym type, else null (never guess across routines). */
export function plannedFor(
  code: string,
  planned: PlannedLiftRef[],
): PlannedLiftRef | null {
  return planned.find((p) => p.sessionType === `gym${code}`) ?? null;
}
