'use client';

import { useState } from 'react';
import type { SetState } from '@/lib/lifting/workoutState';
import { Stepper } from './Stepper';
import { RpeRow } from './RpeRow';

// The current rep set (design 03): weight and reps steppers pre-filled from the
// hint (or the previous set), RPE, and the big Done button.

interface Props {
  set: SetState;
  /** The previous logged set of this exercise, to carry its weight/reps/RPE over. */
  previous: SetState | null;
  restLabel: string | null;
  onDone: (v: { weightKg: number; reps: number; rpe: number | null }) => void;
}

export function SetLogger({ set, previous, restLabel, onDone }: Props) {
  const [weight, setWeight] = useState(
    previous?.weightKg ?? set.targetWeightKg ?? 0,
  );
  const [reps, setReps] = useState(set.targetReps ?? previous?.reps ?? 8);
  const [rpe, setRpe] = useState<number | null>(previous?.rpe ?? null);

  return (
    <div className="lift-card current">
      <div className="small" style={{ color: 'var(--accent)' }}>
        Set {set.setNumber}
      </div>
      <div className="steppers">
        <Stepper
          label="WEIGHT"
          unit="kg"
          value={weight}
          onChange={setWeight}
          step={1}
          longStep={2.5}
          decimals={1}
        />
        <Stepper
          label="REPS"
          value={reps}
          onChange={setReps}
          step={1}
          longStep={1}
        />
      </div>
      <RpeRow value={rpe} onChange={setRpe} />
      <button
        className="btn"
        onClick={() => onDone({ weightKg: weight, reps, rpe })}
      >
        Done{restLabel ? ` · start rest ${restLabel}` : ''}
      </button>
    </div>
  );
}
