'use client';

import type { Rest } from '@/lib/lifting/restTimer';
import type { SetState, TimedHold } from '@/lib/lifting/workoutState';
import { Ring } from './RestTimerRing';

// Timed sets (planks, pogo jumps; design 05): 5 s get-ready, then a work timer
// counting down the prescribed seconds and on past zero. A per-side set runs
// twice, left then right, each with its own get-ready (MZY-619). Everything
// derives from the set's startedAt / sideOneDoneAt, so a reload mid-hold
// resumes correctly. The held times are what get saved (duration_s for the
// first side, duration_other_side_s for the second; reps null).

export const GET_READY_MS = 5_000;

interface Props {
  set: SetState;
  seconds: number;
  now: number;
  perSide: boolean;
  onStart: () => void;
  /** First side of a per-side set finished. */
  onSideDone: (durationS: number) => void;
  onDone: (hold: TimedHold) => void;
}

/** Seconds held, given when this phase's get-ready began. */
export function heldSeconds(phaseStart: number, now: number): number {
  return Math.max(0, Math.round((now - phaseStart - GET_READY_MS) / 1000));
}

const SIDES = ['Left', 'Right'];

function label(ready: boolean, perSide: boolean, side: number): string {
  if (!perSide) return ready ? 'Get ready' : 'Go';
  return `${ready ? 'Get ready' : 'Hold'} · ${SIDES[side]!.toLowerCase()} side`;
}

function IdleCard({
  seconds,
  perSide,
  onStart,
}: {
  seconds: number;
  perSide: boolean;
  onStart: () => void;
}) {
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
}

/** The button under the ring: switch side after the first hold, Done after the last. */
function DoneButton({
  set,
  perSide,
  secondSide,
  held,
  onSideDone,
  onDone,
}: {
  set: SetState;
  perSide: boolean;
  secondSide: boolean;
  held: number;
  onSideDone: (durationS: number) => void;
  onDone: (hold: TimedHold) => void;
}) {
  if (perSide && !secondSide)
    return (
      <button className="btn" onClick={() => onSideDone(held)}>
        Done · switch side
      </button>
    );
  const hold: TimedHold = secondSide
    ? { durationS: set.durationS ?? 0, durationOtherSideS: held }
    : { durationS: held, durationOtherSideS: null };
  return (
    <button className="btn" onClick={() => onDone(hold)}>
      Done
    </button>
  );
}

export function TimedSetTimer({
  set,
  seconds,
  now,
  perSide,
  onStart,
  onSideDone,
  onDone,
}: Props) {
  const { startedAt, sideOneDoneAt } = set;
  if (startedAt == null)
    return <IdleCard seconds={seconds} perSide={perSide} onStart={onStart} />;

  const secondSide = perSide && sideOneDoneAt != null;
  const phaseStart = secondSide ? sideOneDoneAt : startedAt;
  const workStart = phaseStart + GET_READY_MS;
  const ready = now < workStart;
  // Get-ready counts 0:05 → 0:01 on the same brand ring; the hold then counts
  // down the prescribed seconds and on past zero.
  const rest: Rest = ready
    ? { startedAt: phaseStart, endsAt: workStart }
    : { startedAt: workStart, endsAt: workStart + seconds * 1000 };
  return (
    <div className="lift-card current rest" role="timer">
      <div className="eyebrow center">
        {label(ready, perSide, secondSide ? 1 : 0)}
      </div>
      {secondSide && (
        <div className="chips center">
          <span className="chip ok">
            ✓ {SIDES[0]} {set.durationS ?? 0} s
          </span>
        </div>
      )}
      <Ring rest={rest} now={now} />
      {!ready && (
        <DoneButton
          set={set}
          perSide={perSide}
          secondSide={secondSide}
          held={heldSeconds(phaseStart, now)}
          onSideDone={onSideDone}
          onDone={onDone}
        />
      )}
    </div>
  );
}
