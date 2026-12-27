'use client';

import type { Rest } from '@/lib/lifting/restTimer';
import { Ring } from './RestTimerRing';

// Timed sets (planks, pogo jumps; design 05): 5 s get-ready, then a work timer
// counting down the prescribed seconds and on past zero. Everything derives
// from the set's startedAt, so a reload mid-hold resumes correctly. The held
// time is what gets saved (duration_s, reps null).

export const GET_READY_MS = 5_000;

interface Props {
  /** When the set was started (get-ready begins here); null = not started. */
  startedAt: number | null;
  seconds: number;
  now: number;
  perSide: boolean;
  onStart: () => void;
  onDone: (durationS: number) => void;
}

export function heldSeconds(startedAt: number, now: number): number {
  return Math.max(0, Math.round((now - startedAt - GET_READY_MS) / 1000));
}

export function TimedSetTimer({
  startedAt,
  seconds,
  now,
  perSide,
  onStart,
  onDone,
}: Props) {
  if (startedAt == null)
    return (
      <div className="lift-card current">
        <h2>
          {seconds} s{perSide ? ' per side' : ''}
        </h2>
        <button className="btn" onClick={onStart}>
          Start · 5 s get ready
        </button>
      </div>
    );

  const workStart = startedAt + GET_READY_MS;
  const ready = now < workStart;
  // Get-ready counts 0:05 → 0:01 on the same brand ring; the hold then counts
  // down the prescribed seconds and on past zero.
  const rest: Rest = ready
    ? { startedAt, endsAt: workStart }
    : { startedAt: workStart, endsAt: workStart + seconds * 1000 };
  return (
    <div className="lift-card current rest" role="timer">
      <div className="eyebrow center">
        {ready ? 'Get ready' : perSide ? 'Hold · per side' : 'Go'}
      </div>
      <Ring rest={rest} now={now} />
      {!ready && (
        <button
          className="btn"
          onClick={() => onDone(heldSeconds(startedAt, now))}
        >
          Done
        </button>
      )}
    </div>
  );
}
