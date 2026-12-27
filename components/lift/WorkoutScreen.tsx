'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ActiveSession } from '@/lib/lifting/activeSession';
import { currentCursor, segments, setsRemaining } from '@/lib/lifting/cursor';
import { useConfirm } from './ConfirmDialog';
import { clock } from '@/lib/lifting/localDate';
import { useActiveWorkout } from '@/lib/lifting/useActiveWorkout';
import { useNow } from '@/lib/lifting/useNow';
import type { WorkoutAction } from '@/lib/lifting/workoutState';
import { ExercisePanel } from './ExercisePanel';
import { RestPanel } from './RestPanel';
import { SyncChip } from './SyncChip';
import { useScreenAwake } from './useScreenAwake';

// The live workout (designs 03-05). One exercise at a time; while a rest is
// running the rest screen replaces it. All state lives in the reducer + the
// IndexedDB copy (lib/lifting/useActiveWorkout.ts), so a reload resumes here.

function Header({
  active,
  now,
  awake,
}: {
  active: ActiveSession;
  now: number;
  awake: boolean;
}) {
  return (
    <>
      <div className="lift-top">
        <Link href={`/lift/${active.routineCode}`}>
          ‹ Lift {active.routineCode}
        </Link>
        <span className="right">
          <SyncChip />{' '}
          {awake && <span className="sync-chip ok">screen on</span>}
          <span className="lift-clock">
            {clock((now - active.state.startedAt) / 1000)}
          </span>
        </span>
      </div>
      <div className="lift-progress" aria-label="Progress">
        {segments(active.state).map((s, i) => (
          <span key={i} className={s === 'todo' ? '' : s} />
        ))}
      </div>
    </>
  );
}

interface BodyProps {
  active: ActiveSession;
  now: number;
  dispatch: (...a: WorkoutAction[]) => void;
  onFinish: () => void;
}

function Body({ active, now, dispatch, onFinish }: BodyProps) {
  const { confirm, dialog } = useConfirm();
  const cursor = currentCursor(active.state);
  if (!cursor)
    return (
      <div className="lift-card current">
        <h2>All sets done</h2>
        <button className="btn" onClick={onFinish}>
          Finish workout
        </button>
      </div>
    );
  const early = async () => {
    const left = setsRemaining(active.state);
    const msg = `${left} set${left === 1 ? ' is' : 's are'} still to do. Finish the workout anyway?`;
    if (await confirm(msg, 'Finish workout')) onFinish();
  };
  return (
    <>
      {active.state.rest ? (
        <RestPanel
          active={active}
          cursor={cursor}
          now={now}
          dispatch={dispatch}
        />
      ) : (
        <ExercisePanel
          active={active}
          cursor={cursor}
          now={now}
          dispatch={dispatch}
        />
      )}
      {/* Resting is transient and its screen is full; finishing early is offered with the next set. */}
      {!active.state.rest && (
        <button className="link-btn" onClick={early}>
          Finish workout early
        </button>
      )}
      {dialog}
    </>
  );
}

export function WorkoutScreen() {
  const { active, loading, dispatch } = useActiveWorkout();
  const running = !!active && active.state.endedAt == null;
  const now = useNow(running);
  const awake = useScreenAwake(running);
  const router = useRouter();
  const ended = active?.state.endedAt != null;
  const sessionId = active?.state.sessionId;
  useEffect(() => {
    if (ended) router.replace(`/lift/summary?id=${sessionId}`);
  }, [ended, sessionId, router]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!active)
    return (
      <>
        <p>No workout in progress.</p>
        <Link className="btn" href="/lift">
          Back to Lift
        </Link>
      </>
    );
  if (ended) return null;

  const finish = () => {
    dispatch({ type: 'finish', now: Date.now() });
    router.push(`/lift/summary?id=${active.state.sessionId}`);
  };
  return (
    <>
      <Header active={active} now={now} awake={awake} />
      <Body active={active} now={now} dispatch={dispatch} onFinish={finish} />
    </>
  );
}
