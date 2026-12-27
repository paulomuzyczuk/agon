'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { beginWorkout } from '@/lib/lifting/beginWorkout';
import { localDateISO } from '@/lib/lifting/localDate';
import {
  planWorkout,
  routineExercises,
  type ExerciseMeta,
} from '@/lib/lifting/sessionSetup';
import type { ReplicaRow, ReplicaTables } from '@/lib/sync/replicaState';
import { prescriptionText } from './ExerciseHeader';
import { ResumeCard } from './ResumeCard';
import { useLiftData } from './useLiftData';

// Session overview (design 02): the routine's exercises with last weights and
// the hint for each, then Start.

function ExerciseCard({
  n,
  name,
  sets,
  m,
}: {
  n: number;
  name: string;
  sets: number;
  m: ExerciseMeta;
}) {
  return (
    <div className="lift-card">
      <h2>
        {n}. {name}
      </h2>
      <div className="chips">
        <span className="chip">{prescriptionText(sets, m)}</span>
        {m.optional && <span className="chip">optional</span>}
        {m.hint && (
          <span className="chip accent">
            hint {m.hint.weightKg} kg × {m.hint.reps}
          </span>
        )}
      </div>
      {m.last && <p className="small">last: {m.last}</p>}
    </div>
  );
}

function useStart(
  routine: ReplicaRow | undefined,
  tables: ReplicaTables | null,
  today: string,
) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    if (!routine || !tables) return;
    setStarting(true);
    setError(null);
    try {
      await beginWorkout(routine, tables, today, null);
      router.push('/lift/session');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStarting(false);
    }
  };
  return { starting, start, error };
}

export function OverviewScreen({ code }: { code: string }) {
  const { tables, hydrated, routines, active, checked } = useLiftData();
  const today = useMemo(() => localDateISO(), []);
  const routine = routines.find((r) => String(r.code) === code);
  const plan = useMemo(
    () =>
      tables && routine
        ? planWorkout(routineExercises(tables, routine.id), tables, today)
        : null,
    [tables, routine, today],
  );
  const { starting, start, error } = useStart(routine, tables, today);

  if (!routine)
    return (
      <>
        <p>{hydrated ? `No routine "${code}".` : 'Loading…'}</p>
        <Link href="/lift">‹ Lift</Link>
      </>
    );

  return (
    <>
      <div className="lift-top">
        <Link href="/lift">‹ Lift</Link>
      </div>
      <h1>
        {String(routine.code)} — {String(routine.name)}
      </h1>
      {checked && active && <ResumeCard active={active} />}
      {plan?.planned.map((p, i) => (
        <ExerciseCard
          key={plan.meta[i]!.routineExerciseId}
          n={i + 1}
          name={p.exercise}
          sets={p.sets.length}
          m={plan.meta[i]!}
        />
      ))}
      {error && (
        <p className="small" role="alert">
          Could not start the workout: {error}
        </p>
      )}
      {checked && !active && (
        <button className="btn" disabled={starting || !plan} onClick={start}>
          {starting ? 'Starting…' : 'Start workout'}
        </button>
      )}
    </>
  );
}
