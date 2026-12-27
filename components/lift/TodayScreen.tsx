'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import {
  isoWeekday,
  physioDueToday,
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
import { PhysioCard } from './PhysioCard';
import { usePlanned } from './usePlanned';
import { WeekStrip } from './WeekStrip';
import { useLiftData, useRetireExpired } from './useLiftData';

// Today (design 01): tonight's lift with a start button, this week at a glance
// and the progress hints for tonight. Routines and history come from the device
// replica; the plan's start time from GET /api/lifting/today (cached by the
// service worker). On Mon/Wed/Fri until the marathon the home-physio checklist
// card joins in; the routine switches itself off after its end date.

function TonightCard({
  routine,
  plan,
  startTime,
  canStart,
}: {
  routine: ReplicaRow;
  plan: WorkoutPlan | null;
  startTime: string | null;
  canStart: boolean;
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
      {canStart && (
        <Link className="btn" href={`/lift/${String(routine.code)}`}>
          Start workout
        </Link>
      )}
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
      <div className="eyebrow">Progress hints for tonight</div>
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
      <div className="eyebrow">Other workouts</div>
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
  useRetireExpired(routines, today);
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
      <div className="lift-head">
        <svg
          className="brand-mark"
          width="30"
          height="30"
          viewBox="0 0 64 64"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-label="Agon"
          role="img"
        >
          <path
            d="M22 26v-8M27 26v-13M32 26v-18M37 26v-13M42 26v-8"
            stroke="#aebf92"
            strokeWidth="4"
          />
          <path
            d="M32 20c11 0 19 8 19 20v8c0 9-5 15-10 17V46M32 20c-11 0-19 8-19 20v8c0 9 5 15 10 17V46"
            stroke="#f6a06b"
            strokeWidth="4.5"
          />
          <path d="M32 35v25" stroke="#f6a06b" strokeWidth="4.5" />
          <path d="M21 37h5M38 37h5" stroke="#f6a06b" strokeWidth="4.5" />
        </svg>
      </div>
      <div className="eyebrow accent">
        {new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
      </div>
      <h1>Today</h1>
      {checked && active && <ResumeCard active={active} />}
      {tonight ? (
        <TonightCard
          routine={tonight}
          plan={plan}
          startTime={planned[0]?.startTime ?? null}
          canStart={!(checked && active)}
        />
      ) : (
        <div className="lift-card">
          <h2>{hydrated ? 'No lift scheduled today' : 'Loading routines…'}</h2>
        </div>
      )}
      {physioDueToday(routines, today) && (
        <PhysioCard routine={physioDueToday(routines, today)!} />
      )}
      <WeekStrip days={tables ? weekStrip(tables, today) : []} />
      {plan && <Hints plan={plan} />}
      <OtherWorkouts lifts={lifts} />
    </>
  );
}
