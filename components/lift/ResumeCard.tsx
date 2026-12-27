'use client';

import Link from 'next/link';
import type { ActiveSession } from '@/lib/lifting/activeSession';
import { discardWorkout } from '@/lib/lifting/discardWorkout';
import { useConfirm } from './ConfirmDialog';

export function ResumeCard({ active }: { active: ActiveSession }) {
  const { confirm, dialog } = useConfirm();
  const finished = active.state.endedAt != null;
  const href = finished
    ? `/lift/summary?id=${active.state.sessionId}`
    : '/lift/session';
  const discard = async () => {
    if (
      !(await confirm(
        'Discard this workout and everything logged in it?',
        'Discard',
      ))
    )
      return;
    await discardWorkout(active);
    window.location.reload();
  };
  return (
    <div className="lift-card current">
      <h2>
        {finished ? 'Workout finished, not saved yet' : 'Workout in progress'}
      </h2>
      <p className="small">
        Lift {active.routineCode} · {active.routineName}
      </p>
      <Link className="btn" href={href}>
        {finished ? 'Review & save' : 'Resume workout'}
      </Link>
      <button className="link-btn" onClick={discard}>
        Discard workout
      </button>
      {dialog}
    </div>
  );
}
