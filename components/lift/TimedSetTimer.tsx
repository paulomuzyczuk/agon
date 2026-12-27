'use client';

import { restView, type Rest } from '@/lib/lifting/restTimer';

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
  if (now < workStart)
    return (
      <div className="lift-card current rest" role="timer">
        <p className="muted">GET READY</p>
        <div className="rest-ring">
          <div className="digits">
            <span className="time">{Math.ceil((workStart - now) / 1000)}</span>
          </div>
        </div>
      </div>
    );

  const work: Rest = {
    startedAt: workStart,
    endsAt: workStart + seconds * 1000,
  };
  const view = restView(work, now);
  return (
    <div className="lift-card current rest" role="timer">
      <p className="muted">{perSide ? 'HOLD · PER SIDE' : 'GO'}</p>
      <div className="rest-ring">
        <div className="digits">
          <span
            className={`time${view.visible ? '' : ' hidden'}${view.phase === 'overrun' ? ' over' : ''}`}
          >
            {view.text}
          </span>
        </div>
      </div>
      <button
        className="btn"
        onClick={() => onDone(heldSeconds(startedAt, now))}
      >
        Done
      </button>
    </div>
  );
}
