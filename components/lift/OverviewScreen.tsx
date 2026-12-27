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
import { plannedFor } from '@/lib/lifting/planned';
import { prescriptionText } from './ExerciseHeader';
import { usePlanned } from './usePlanned';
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
      <div className="name">
        {n}. {name}
      </div>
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
  plannedSessionId: string | null,
) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    if (!routine || !tables) return;
    setStarting(true);
    setError(null);
    try {
      await beginWorkout(routine, tables, today, plannedSessionId);
      router.push('/lift/session');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStarting(false);
    }
  };
  return { starting, start, error };
}

function StartBar({
  error,
  show,
  starting,
  ready,
  onStart,
}: {
  error: string | null;
  show: boolean;
  starting: boolean;
  ready: boolean;
  onStart: () => void;
}) {
  return (
    <>
      {error && (
        <p className="small" role="alert">
          Could not start the workout: {error}
        </p>
      )}
      {show && (
        <div className="lift-dock">
          <button
            className="btn"
            disabled={starting || !ready}
            onClick={onStart}
          >
            {starting ? 'Starting…' : 'Start workout'}
          </button>
        </div>
      )}
    </>
  );
}

function NotFound({ code, hydrated }: { code: string; hydrated: boolean }) {
  return (
    <>
      <p>{hydrated ? `No routine "${code}".` : 'Loading…'}</p>
      <Link href="/lift">‹ Lift</Link>
    </>
  );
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
  const planned = usePlanned(today);
  const link = routine ? plannedFor(String(routine.code), planned) : null;
  const { starting, start, error } = useStart(
    routine,
    tables,
    today,
    link?.id ?? null,
  );

  if (!routine) return <NotFound code={code} hydrated={hydrated} />;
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
      <StartBar
        error={error}
        show={checked && !active}
        starting={starting}
        ready={!!plan}
        onStart={start}
      />
    </>
  );
}
