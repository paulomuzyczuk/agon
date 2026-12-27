'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { clearActive, type ActiveSession } from '@/lib/lifting/activeSession';
import { discardWorkout } from '@/lib/lifting/discardWorkout';
import { useConfirm } from './ConfirmDialog';
import { bestE1RMBefore } from '@/lib/lifting/history';
import { finishRows, type FinishInfo } from '@/lib/lifting/liftRows';
import { clock } from '@/lib/lifting/localDate';
import { summarizeWorkout, type WorkoutSummary } from '@/lib/lifting/summary';
import { submitRows } from '@/lib/sync/client';
import type { ReplicaTables } from '@/lib/sync/replicaState';
import { useLiftData } from './useLiftData';

// Summary (design 06): the numbers, the knee check and Save. Saving writes the
// session's end, duration and knee check through the outbox, then drops the
// local copy of the workout.

type Knee = FinishInfo['kneeCheck'];
const KNEE: NonNullable<Knee>[] = ['fine', 'sore', 'pain'];

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="stat">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

function Stats({ s }: { s: WorkoutSummary }) {
  const rest =
    s.prescribedRestS == null
      ? ''
      : ` (prescribed ${clock(s.prescribedRestS)})`;
  return (
    <>
      <div className="hero">
        {s.volumeKg.toLocaleString()} <span className="unit">kg volume</span>
      </div>
      <p className="small">{s.setsLogged} working sets</p>
      <div className="lift-card stats">
        <Stat value={`${s.durationMin} min`} label="duration" />
        <Stat
          value={s.avgRestS == null ? '–' : clock(s.avgRestS)}
          label={`avg rest${rest}`}
        />
        <Stat
          value={s.avgRpe == null ? '–' : s.avgRpe.toFixed(1)}
          label="avg RPE"
        />
        <Stat
          value={`${s.hintsFollowed}/${s.hintsShown}`}
          label="hints followed"
        />
        <Stat value={String(s.newBests.length)} label="new e1RM bests" />
      </div>
    </>
  );
}

function KneeCheck({
  value,
  onChange,
}: {
  value: Knee;
  onChange: (k: Knee) => void;
}) {
  return (
    <div className="lift-card">
      <div className="eyebrow">How did the knee feel?</div>
      <div className="knee">
        {KNEE.map((k) => (
          <button
            key={k}
            className={value === k ? 'on' : ''}
            aria-pressed={value === k}
            onClick={() => onChange(value === k ? null : k)}
          >
            {k}
          </button>
        ))}
      </div>
    </div>
  );
}

function summaryOf(
  active: ActiveSession | null,
  tables: ReplicaTables | null,
): WorkoutSummary | null {
  if (!active || !tables) return null;
  const prior = Object.fromEntries(
    active.state.exercises.map((e) => [
      e.exercise,
      bestE1RMBefore(tables, e.exercise, active.date),
    ]),
  );
  return summarizeWorkout(
    active.state,
    active.meta.map((m) => m.restS),
    prior,
  );
}

function Gate({ children }: { children: string }) {
  return <p className="muted">{children}</p>;
}

export function SummaryScreen() {
  const id = useSearchParams().get('id');
  const { tables, active, checked } = useLiftData();
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [knee, setKnee] = useState<Knee>(null);
  const [saving, setSaving] = useState(false);
  const summary = useMemo(() => summaryOf(active, tables), [active, tables]);

  if (!checked) return <Gate>Loading…</Gate>;
  if (!active || active.state.sessionId !== id)
    return (
      <>
        <Gate>This workout is already saved, or was discarded.</Gate>
        <Link className="btn" href="/lift">
          Back to Lift
        </Link>
      </>
    );
  if (active.state.endedAt == null)
    return (
      <Link className="btn" href="/lift/session">
        Workout still in progress
      </Link>
    );
  if (!summary) return <Gate>Loading…</Gate>;

  const discard = async () => {
    if (
      !(await confirm(
        'Discard this workout and everything logged in it?',
        'Discard',
      ))
    )
      return;
    await discardWorkout(active);
    router.push('/lift');
  };

  const save = async () => {
    setSaving(true);
    try {
      const effort =
        summary.avgRpe == null
          ? null
          : Math.min(10, Math.max(1, Math.round(summary.avgRpe)));
      await submitRows({
        label: `Lift ${active.routineCode} saved`,
        rows: finishRows(active.state, {
          kneeCheck: knee,
          perceivedEffort: effort,
        }),
      });
      await clearActive();
      router.push('/lift');
    } catch {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="lift-top">
        <span>
          Lift {active.routineCode} · {active.routineName}
        </span>
      </div>
      <h1>Workout done</h1>
      <Stats s={summary} />
      {summary.newBests.length > 0 && (
        <p className="small">New best: {summary.newBests.join(', ')}</p>
      )}
      <KneeCheck value={knee} onChange={setKnee} />
      <button className="btn" disabled={saving} onClick={save}>
        {saving ? 'Saving…' : 'Save'}
      </button>
      <button className="link-btn" disabled={saving} onClick={discard}>
        Discard
      </button>
      {dialog}
    </>
  );
}
