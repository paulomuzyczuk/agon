import type { ExerciseState, SetState } from '@/lib/lifting/workoutState';
import { clock } from '@/lib/lifting/localDate';

/** "37 s", or "37 s + 35 s" for a per-side set. */
export function holdText(s: SetState): string {
  return s.durationOtherSideS == null
    ? `${s.durationS ?? 0} s`
    : `${s.durationS ?? 0} s + ${s.durationOtherSideS} s`;
}

export function LoggedRow({ s }: { s: SetState }) {
  const what = s.reps == null ? holdText(s) : `${s.weightKg} kg × ${s.reps}`;
  return (
    <div className="set-row logged">
      <span>
        {s.setNumber} &nbsp; <b>{what}</b>
        {s.rpe != null && <> &nbsp; RPE {s.rpe}</>}
      </span>
      <span>
        {s.restS != null && (
          <span className="small muted">rested {clock(s.restS)} &nbsp;</span>
        )}
        <span className="tick">✓</span>
      </span>
    </div>
  );
}

export function UpcomingRow({ s }: { s: SetState }) {
  const what =
    s.targetWeightKg != null
      ? `${s.targetWeightKg} kg × ${s.targetReps ?? ''}`
      : s.targetReps == null
        ? ''
        : `${s.targetReps} reps`;
  return (
    <div className="set-row">
      <span>
        {s.setNumber} &nbsp; {what}
      </span>
    </div>
  );
}

export function loggedSets(e: ExerciseState): SetState[] {
  return e.sets.filter((s) => s.completedAt != null);
}
