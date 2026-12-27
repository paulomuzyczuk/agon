'use client';

import { prescriptionText } from './ExerciseHeader';
import { TimedSetTimer } from './TimedSetTimer';
import type { ExerciseMeta } from '@/lib/lifting/sessionSetup';
import type { SetState, TimedHold } from '@/lib/lifting/workoutState';

// One row of the home-physio checklist (design 07): a checkbox that fills when
// every set is done, the prescription, a dot per set, and either a tap-to-log
// dot (rep items) or a Start button / timer (timed items).

interface Props {
  name: string;
  meta: ExerciseMeta;
  sets: number;
  /** The exercise's sets as logged so far (empty before the first tap). */
  logged: SetState[];
  /** The set currently being timed, if any (startedAt set, not completed). */
  running: SetState | null;
  now: number;
  onLogRep: () => void;
  onStartTimed: () => void;
  onSideDoneTimed: (durationS: number) => void;
  onDoneTimed: (hold: TimedHold) => void;
}

function Dots({ total, done }: { total: number; done: number }) {
  return (
    <div className="dots" aria-label={`${done} of ${total} sets`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`dot${i < done ? ' on' : i === done ? ' next' : ''}`}
        />
      ))}
    </div>
  );
}

function Action({ p, complete }: { p: Props; complete: boolean }) {
  if (complete) return null;
  if (p.meta.mode === 'reps')
    return (
      <button className="btn secondary mini" onClick={p.onLogRep}>
        Set done
      </button>
    );
  if (p.running) return null;
  return (
    <button className="btn secondary mini" onClick={p.onStartTimed}>
      Start
    </button>
  );
}

export function PhysioItem(p: Props) {
  const done = p.logged.filter((s) => s.completedAt != null).length;
  const complete = done >= p.sets;
  return (
    <div className="physio-item">
      <div className="physio-row">
        <span className={`check${complete ? ' on' : ''}`}>
          {complete ? '✓' : ''}
        </span>
        <div className="physio-text">
          <b>{p.name}</b>
          <div className="small muted">{prescriptionText(p.sets, p.meta)}</div>
          <Dots total={p.sets} done={done} />
        </div>
        <Action p={p} complete={complete} />
      </div>
      {!complete && p.running && (
        <TimedSetTimer
          set={p.running}
          seconds={p.meta.seconds ?? 30}
          now={p.now}
          perSide={p.meta.perSide}
          onStart={p.onStartTimed}
          onSideDone={p.onSideDoneTimed}
          onDone={p.onDoneTimed}
        />
      )}
    </div>
  );
}
