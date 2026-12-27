import type { ExerciseMeta } from '@/lib/lifting/sessionSetup';
import { clock } from '@/lib/lifting/localDate';

export function prescriptionText(sets: number, m: ExerciseMeta): string {
  if (m.mode === 'time')
    return `${sets} × ${m.seconds} s${m.perSide ? ' per side' : ''}`;
  const reps =
    m.repMin === m.repMax ? `${m.repMax}` : `${m.repMin}–${m.repMax}`;
  return `${sets} × ${reps}${m.perSide ? ' per side' : ''}`;
}

export function ExerciseHeader({
  name,
  sets,
  meta,
  swappedFrom,
}: {
  name: string;
  sets: number;
  meta: ExerciseMeta;
  swappedFrom: string | null;
}) {
  return (
    <>
      <h1>{name}</h1>
      <div className="chips">
        <span className="chip">{prescriptionText(sets, meta)}</span>
        <span className="chip">rest {clock(meta.restS)}</span>
        {meta.supersetGroup && <span className="chip">superset</span>}
        {meta.optional && <span className="chip">optional</span>}
        {swappedFrom && (
          <span className="chip warn">swapped from {swappedFrom}</span>
        )}
        {meta.notes && <span className="chip">{meta.notes}</span>}
      </div>
    </>
  );
}
