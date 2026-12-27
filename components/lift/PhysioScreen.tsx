'use client';

import { useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clearActive } from '@/lib/lifting/activeSession';
import { beginWorkout } from '@/lib/lifting/beginWorkout';
import { finishRows } from '@/lib/lifting/liftRows';
import { localDateISO } from '@/lib/lifting/localDate';
import { planWorkout, routineExercises } from '@/lib/lifting/sessionSetup';
import { useActiveWorkout } from '@/lib/lifting/useActiveWorkout';
import { useNow } from '@/lib/lifting/useNow';
import {
  timedLog,
  workoutReducer,
  type WorkoutAction,
} from '@/lib/lifting/workoutState';
import { submitRows } from '@/lib/sync/client';
import { PhysioItem } from './PhysioItem';
import { useLiftData } from './useLiftData';

// Home physio (design 07): Mon/Wed/Fri until the marathon, one checklist (the
// 'daily' block is folded in, decision 3). It reuses the workout reducer and
// storage under its own key, so it runs beside a lift. The session is only
// created on the first tap; Finish & log closes it as session_type 'physio'.

export function PhysioScreen() {
  const { tables, hydrated, routines } = useLiftData();
  const { active, loading, dispatch, adopt } = useActiveWorkout('physio');
  const router = useRouter();
  const today = useMemo(() => localDateISO(), []);
  const starting = useRef(false);
  const running = !!active && active.state.endedAt == null;
  const now = useNow(running);
  const routine = routines.find(
    (r) => r.kind === 'physio' && r.active !== false,
  );
  const plan = useMemo(
    () =>
      tables && routine
        ? planWorkout(routineExercises(tables, routine.id), tables, today)
        : null,
    [tables, routine, today],
  );

  if (loading || !plan || !routine)
    return (
      <p className="muted">
        {hydrated && !routine ? 'The physio routine has ended.' : 'Loading…'}
      </p>
    );

  // The first tap creates the session (offline-safe: IndexedDB first, then the outbox).
  const act = async (a: WorkoutAction) => {
    if (!active && !starting.current) {
      starting.current = true;
      adopt(await beginWorkout(routine, tables!, today, null, 'physio'));
    }
    dispatch(a);
  };

  const exercises = active?.state.exercises ?? [];
  const doneItems = plan.planned.filter((p, i) => {
    const sets =
      exercises[i]?.sets.filter((s) => s.completedAt != null).length ?? 0;
    return sets >= p.sets.length;
  }).length;
  const anyLogged = exercises.some((e) =>
    e.sets.some((s) => s.completedAt != null),
  );

  const finish = async () => {
    if (!active) return;
    const ended = workoutReducer(active.state, {
      type: 'finish',
      now: Date.now(),
    });
    await submitRows({
      label: 'Physio saved',
      rows: finishRows(ended, { kneeCheck: null, perceivedEffort: null }),
    });
    await clearActive('physio');
    router.push('/lift');
  };

  return (
    <>
      <div className="lift-top">
        <Link href="/lift">‹ Today</Link>
        <span className="muted">
          {doneItems} / {plan.planned.length}
        </span>
      </div>
      <h1>Home physio</h1>
      <div className="chips">
        <span className="chip">Mon · Wed · Fri</span>
        <span className="chip">until the marathon</span>
      </div>
      <div className="lift-card physio-list">
        {plan.planned.map((p, i) => (
          <PhysioItem
            key={plan.meta[i]!.routineExerciseId}
            name={p.exercise}
            meta={plan.meta[i]!}
            sets={p.sets.length}
            logged={exercises[i]?.sets ?? []}
            running={
              exercises[i]?.sets.find(
                (s) => s.startedAt != null && s.completedAt == null,
              ) ?? null
            }
            now={now}
            onLogRep={() =>
              act({
                type: 'logSet',
                exercise: i,
                now: Date.now(),
                reps: plan.meta[i]!.repMax,
                weightKg: null,
                rpe: null,
              })
            }
            onStartTimed={() =>
              act({ type: 'startSet', exercise: i, now: Date.now() })
            }
            onSideDoneTimed={(durationS) =>
              act({
                type: 'finishSide',
                exercise: i,
                now: Date.now(),
                durationS,
              })
            }
            onDoneTimed={(hold) => act(timedLog(i, Date.now(), hold))}
          />
        ))}
      </div>
      <button className="btn" disabled={!anyLogged} onClick={finish}>
        Finish &amp; log
      </button>
    </>
  );
}
