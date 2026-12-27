import type { ExerciseMeta } from '@/lib/lifting/sessionSetup';

const WHY: Record<string, string> = {
  reached_top: 'every set hit the top of the range last time.',
  add_rep: 'one more rep than last time.',
  hold_hard: 'the top of the range, but it was hard: hold the weight.',
  below_min_twice: 'two sessions under the range: back off a step.',
};

export function HintCard({ meta }: { meta: ExerciseMeta }) {
  if (!meta.hint && !meta.last) return null;
  return (
    <div className="lift-card hint">
      <div
        className="small"
        style={{ display: 'flex', justifyContent: 'space-between' }}
      >
        <span style={{ color: 'var(--accent)' }}>Progress hint</span>
        {meta.last && <span>last: {meta.last}</span>}
      </div>
      {meta.hint && (
        <div>
          Try {meta.hint.weightKg} kg × {meta.hint.reps} —{' '}
          {WHY[meta.hint.reason]}
        </div>
      )}
    </div>
  );
}
