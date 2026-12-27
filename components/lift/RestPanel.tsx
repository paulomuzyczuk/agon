'use client';

import type { ActiveSession } from '@/lib/lifting/activeSession';
import type { Cursor } from '@/lib/lifting/cursor';
import type { WorkoutAction } from '@/lib/lifting/workoutState';
import { RestTimerRing } from './RestTimerRing';
import { holdText } from './SetRows';

interface Props {
  active: ActiveSession;
  cursor: Cursor;
  now: number;
  dispatch: (...a: WorkoutAction[]) => void;
}

function lastLogged(a: ActiveSession, exercise: number): string {
  const sets = a.state.exercises[exercise]!.sets.filter(
    (s) => s.completedAt != null,
  );
  const last = sets.at(-1);
  if (!last) return '';
  const what =
    last.reps == null ? holdText(last) : `${last.weightKg} kg × ${last.reps}`;
  return `Set ${last.setNumber} logged · ${what}${last.rpe != null ? ` · RPE ${last.rpe}` : ''}`;
}

function upNext(a: ActiveSession, c: Cursor, restExercise: number): string {
  const e = a.state.exercises[c.exercise]!;
  const s = e.sets[c.set]!;
  const what =
    s.targetWeightKg != null
      ? ` · ${s.targetWeightKg} kg × ${s.targetReps ?? ''}`
      : '';
  return c.exercise === restExercise
    ? `Set ${s.setNumber}${what}`
    : `${e.exercise} · set ${s.setNumber}${what}`;
}

export function RestPanel({ active, cursor, now, dispatch }: Props) {
  const rest = active.state.rest!;
  const meta = active.meta[rest.exercise]!;
  const over = now >= rest.endsAt;
  const next = active.state.exercises[cursor.exercise]!.sets[cursor.set]!;
  const label = `${over ? 'Start' : 'Skip rest · start'} set ${next.setNumber}`;
  return (
    <RestTimerRing
      rest={rest}
      now={now}
      prescribedS={meta.restS}
      title={active.state.exercises[rest.exercise]!.exercise}
      subtitle={lastLogged(active, rest.exercise)}
      upNext={upNext(active, cursor, rest.exercise)}
      startLabel={label}
      onAdjust={(deltaMs) => dispatch({ type: 'adjustRest', deltaMs })}
      onStart={() =>
        dispatch({
          type: 'startSet',
          exercise: cursor.exercise,
          now: Date.now(),
        })
      }
    />
  );
}
