'use client';

import { useEffect, useState } from 'react';
import type { ActiveSession } from '@/lib/lifting/activeSession';
import { setsRemaining, type Cursor } from '@/lib/lifting/cursor';
import { clock } from '@/lib/lifting/localDate';
import type { WorkoutAction } from '@/lib/lifting/workoutState';
import { ExerciseHeader } from './ExerciseHeader';
import { HintCard } from './HintCard';
import { SetLogger } from './SetLogger';
import { LoggedRow, UpcomingRow } from './SetRows';
import { SwapForm } from './SwapForm';
import { TimedSetTimer } from './TimedSetTimer';

interface Props {
  active: ActiveSession;
  cursor: Cursor;
  now: number;
  dispatch: (...a: WorkoutAction[]) => void;
}

export function ExercisePanel({ active, cursor, now, dispatch }: Props) {
  const [swapping, setSwapping] = useState(false);
  const idx = cursor.exercise;
  const ex = active.state.exercises[idx]!;
  const meta = active.meta[idx]!;
  const set = ex.sets[cursor.set]!;
  const timed = meta.mode === 'time';
  const more = setsRemaining(active.state) > 1;

  // A rep set starts when it comes up (the athlete already tapped to get here);
  // a timed set waits for its own Start so the 5 s get-ready is deliberate.
  useEffect(() => {
    if (!timed && set.startedAt == null)
      dispatch({ type: 'startSet', exercise: idx, now: Date.now() });
  }, [timed, set.startedAt, idx, set.id, dispatch]);

  const finish = (log: Extract<WorkoutAction, { type: 'logSet' }>) =>
    dispatch(
      log,
      ...(more
        ? [{ type: 'startRest' as const, now: log.now, durationS: meta.restS }]
        : []),
    );

  const previous =
    [...ex.sets]
      .slice(0, cursor.set)
      .reverse()
      .find((s) => s.completedAt != null) ?? null;

  return (
    <>
      <ExerciseHeader
        name={ex.exercise}
        sets={ex.sets.length}
        meta={meta}
        swappedFrom={ex.swappedFrom}
      />
      <HintCard meta={meta} />
      {ex.sets.map((s, i) => {
        if (s.completedAt != null) return <LoggedRow key={s.id} s={s} />;
        if (i !== cursor.set) return <UpcomingRow key={s.id} s={s} />;
        return timed ? (
          <TimedSetTimer
            key={s.id}
            startedAt={s.startedAt}
            seconds={meta.seconds ?? 30}
            now={now}
            perSide={meta.perSide}
            onStart={() =>
              dispatch({ type: 'startSet', exercise: idx, now: Date.now() })
            }
            onDone={(durationS) =>
              finish({
                type: 'logSet',
                exercise: idx,
                now: Date.now(),
                reps: null,
                weightKg: null,
                rpe: null,
                durationS,
              })
            }
          />
        ) : (
          <SetLogger
            key={s.id}
            set={s}
            previous={previous}
            restLabel={more ? clock(meta.restS) : null}
            onDone={(v) =>
              finish({
                type: 'logSet',
                exercise: idx,
                now: Date.now(),
                reps: v.reps,
                weightKg: v.weightKg,
                rpe: v.rpe,
              })
            }
          />
        );
      })}
      {swapping && (
        <SwapForm
          current={ex.exercise}
          onCancel={() => setSwapping(false)}
          onSwap={(to) => {
            dispatch({ type: 'swapExercise', exercise: idx, to });
            setSwapping(false);
          }}
        />
      )}
      <div className="lift-foot">
        <button className="link-btn" onClick={() => setSwapping(true)}>
          Swap
        </button>
        <button
          className="link-btn"
          onClick={() => dispatch({ type: 'skipExercise', exercise: idx })}
        >
          Skip
        </button>
        <button
          className="link-btn"
          onClick={() =>
            dispatch({
              type: 'addSet',
              exercise: idx,
              id: crypto.randomUUID(),
              plan: {
                targetReps: set.targetReps,
                targetWeightKg: previous?.weightKg ?? set.targetWeightKg,
                hintWeightKg: null,
                hintReps: null,
              },
            })
          }
        >
          Add set
        </button>
      </div>
    </>
  );
}
