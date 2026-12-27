'use client';

import { useState } from 'react';
import { ADJUST_STEP_MS, restView, type Rest } from '@/lib/lifting/restTimer';
import { clock } from '@/lib/lifting/localDate';

// The rest screen (design 04). Time is always derived from rest.endsAt and
// `now`, so it is right after the phone slept. At zero the digits blink three
// times (display only: no sound, no vibration, no screen flash), then stay at
// 0:00 and count up (+0:12) until the next set is started (decision 6). A
// toggle blows the view up to a full-screen overlay.

const R = 112;
const CIRC = 2 * Math.PI * R;

interface Props {
  rest: Rest;
  now: number;
  prescribedS: number;
  title: string;
  subtitle: string;
  upNext: string;
  startLabel: string;
  onAdjust: (deltaMs: number) => void;
  onStart: () => void;
}

function Ring({ rest, now }: { rest: Rest; now: number }) {
  const total = Math.max(1, rest.endsAt - rest.startedAt);
  const left = Math.min(1, Math.max(0, (rest.endsAt - now) / total));
  const view = restView(rest, now);
  return (
    <div className="rest-ring" role="timer" aria-live="off">
      <svg viewBox="0 0 260 260" aria-hidden="true">
        <circle
          className="track"
          cx="130"
          cy="130"
          r={R}
          fill="none"
          strokeWidth="14"
        />
        <circle
          className="bar"
          cx="130"
          cy="130"
          r={R}
          fill="none"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={CIRC}
          strokeDashoffset={CIRC * (1 - left)}
        />
      </svg>
      <div className="digits">
        <span
          className={`time${view.visible ? '' : ' hidden'}${view.phase === 'overrun' ? ' over' : ''}`}
        >
          {view.text}
        </span>
      </div>
    </div>
  );
}

export function RestTimerRing(p: Props) {
  const [full, setFull] = useState(false);

  const toggleFull = () => {
    const next = !full;
    setFull(next);
    // Best effort on top of the CSS overlay; the overlay alone is the portable part.
    const doc = document as Document & { fullscreenElement?: Element | null };
    if (next)
      void document.documentElement.requestFullscreen?.().catch(() => {});
    else if (doc.fullscreenElement)
      void document.exitFullscreen?.().catch(() => {});
  };

  return (
    <section className={`rest${full ? ' full' : ''}`}>
      {!full && (
        <>
          <h1>{p.title}</h1>
          <p className="muted">{p.subtitle}</p>
        </>
      )}
      <p className="muted" style={{ letterSpacing: '0.08em', marginBottom: 0 }}>
        RESTING
      </p>
      <Ring rest={p.rest} now={p.now} />
      <p className="muted">of {clock(p.prescribedS)} prescribed</p>
      <div className="rest-adjust">
        <button
          className="btn secondary"
          onClick={() => p.onAdjust(-ADJUST_STEP_MS)}
        >
          − 15 s
        </button>
        <button
          className="btn secondary"
          onClick={() => p.onAdjust(ADJUST_STEP_MS)}
        >
          + 15 s
        </button>
      </div>
      <div className="lift-card">
        <div className="small">Up next</div>
        <b>{p.upNext}</b>
        <div className="small">
          Rest taken is saved on the previous set when the next one starts.
        </div>
      </div>
      <button className="btn" onClick={p.onStart}>
        {p.startLabel}
      </button>
      <button className="link-btn" onClick={toggleFull}>
        {full ? 'Exit full screen' : 'Full screen'}
      </button>
    </section>
  );
}
