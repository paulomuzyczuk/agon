'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  isoWeekday,
  routineForWeekday,
  weekStrip,
} from '@/lib/lifting/history';
import { localDateISO } from '@/lib/lifting/localDate';
import {
  planWorkout,
  routineExercises,
  type WorkoutPlan,
} from '@/lib/lifting/sessionSetup';
import type { ReplicaRow } from '@/lib/sync/replicaState';
import { ResumeCard } from './ResumeCard';
import { WeekStrip } from './WeekStrip';
import { useLiftData } from './useLiftData';

// Today (design 01): tonight's lift with a start button, this week at a glance
// and the progress hints for tonight. Routines and history come from the device
// replica; the plan's start time from GET /api/lifting/today (cached by the
// service worker). Physio joins in with its own checklist (milestone 4).

interface Planned {
  id: string;
  description: string | null;
  startTime: string | null;
}

function usePlanned(today: string): Planned[] {
  const [planned, setPlanned] = useState<Planned[]>([]);
  useEffect(() => {
    fetch(`/api/lifting/today?date=${today}`)
      .then((r) =>
        r.ok ? (r.json() as Promise<{ planned: Planned[] }>) : null,
      )
      .then((b) => b && setPlanned(b.planned))
      .catch(() => {}); // offline and never cached: the routine card still works
  }, [today]);
  return planned;
}

function TonightCard({
  routine,
  plan,
  startTime,
}: {
  routine: ReplicaRow;
  plan: WorkoutPlan | null;
  startTime: string | null;
}) {
  const names = plan?.planned.map((p) => p.exercise) ?? [];
  return (
    <div className="lift-card">
      <h2>
        Lift {String(routine.code)} — {String(routine.name)}
      </h2>
      <div className="chips">
        {startTime && <span className="chip">{startTime}</span>}
        {plan && <span className="chip">{names.length} exercises</span>}
        <span className="chip accent">Tonight</span>
      </div>
      <p className="small">
        {names.slice(0, 4).join(' · ')}
        {names.length > 4 ? ` · +${names.length - 4} more` : ''}
      </p>
      <Link className="btn" href={`/lift/${String(routine.code)}`}>
        Start workout
      </Link>
    </div>
  );
}

function Hints({ plan }: { plan: WorkoutPlan }) {
  const hints = plan.planned
    .map((p, i) => ({ name: p.exercise, hint: plan.meta[i]!.hint }))
    .filter((h) => h.hint)
    .slice(0, 4);
  if (hints.length === 0) return null;
  return (
    <div className="lift-card">
      <h2>Progress hints for tonight</h2>
      {hints.map((h) => (
        <div key={h.name} className="hint-line">
          <span>{h.name}</span>
          <b>
            {h.hint!.weightKg} kg × {h.hint!.reps}
          </b>
        </div>
      ))}
    </div>
  );
}

function OtherWorkouts({ lifts }: { lifts: ReplicaRow[] }) {
  if (lifts.length === 0) return null;
  return (
    <div className="lift-card">
      <h2>Other workouts</h2>
      <div className="chips">
        {lifts.map((r) => (
          <Link key={r.id} className="chip" href={`/lift/${String(r.code)}`}>
            {String(r.code)} · {String(r.name)}
          </Link>
        ))}
      </div>
    </div>
  );
}

export function TodayScreen() {
  const { tables, hydrated, routines, active, checked } = useLiftData();
  const today = useMemo(() => localDateISO(), []);
  const planned = usePlanned(today);
  const tonight = routineForWeekday(routines, isoWeekday(today));
  const lifts = routines
    .filter((r) => r.kind === 'lift')
    .sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const plan = useMemo(
    () =>
      tables && tonight
        ? planWorkout(routineExercises(tables, tonight.id), tables, today)
        : null,
    [tables, tonight, today],
  );

  return (
    <>
      <p className="muted" style={{ margin: 0 }}>
        {new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
      </p>
      <h1>Today</h1>
      {checked && active && <ResumeCard active={active} />}
      {tonight ? (
        <TonightCard
          routine={tonight}
          plan={plan}
          startTime={planned[0]?.startTime ?? null}
        />
      ) : (
        <div className="lift-card">
          <h2>{hydrated ? 'No lift scheduled today' : 'Loading routines…'}</h2>
        </div>
      )}
      <WeekStrip days={tables ? weekStrip(tables, today) : []} />
      {plan && <Hints plan={plan} />}
      <OtherWorkouts lifts={lifts} />
    </>
  );
}
