import { fmtHoursMin } from '@/lib/sleepEntry';
import type { SleepNight } from '@/lib/homeBrief';
import { READINESS_VERSION, type Readiness } from '@/lib/readiness';

// The Figma home's top card (MZY-615): the readiness ring on the left, last
// night's sleep on the right. The score is the PROVISIONAL v0 of lib/readiness.ts:
// the card says so, and "How this is worked out" shows every input, so a number
// that is a first guess is never mistaken for a measurement.

const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const BAND_LABEL = { good: 'Good', fair: 'Fair', low: 'Low' } as const;

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function Ring({ readiness }: { readiness: Readiness }) {
  const score = readiness.score;
  const dash = score === null ? 0 : (score / 100) * CIRCUMFERENCE;
  return (
    <div
      className="ready-ring"
      role="img"
      aria-label={
        score === null
          ? 'Readiness: not enough data'
          : `Readiness ${score} out of 100`
      }
    >
      <svg viewBox="0 0 104 104" width="104" height="104" aria-hidden>
        <circle
          cx="52"
          cy="52"
          r={RADIUS}
          fill="none"
          strokeWidth="10"
          className="ring-track"
        />
        {score !== null && (
          <circle
            cx="52"
            cy="52"
            r={RADIUS}
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${CIRCUMFERENCE}`}
            transform="rotate(-90 52 52)"
            className={`ring-arc ${readiness.band}`}
          />
        )}
      </svg>
      <span className="ring-score">{score ?? '—'}</span>
    </div>
  );
}

function SleepSide({ sleep }: { sleep: SleepNight | null }) {
  if (!sleep)
    return <p className="ready-muted">No sleep data for last night.</p>;
  const st = sleep.stages;
  const total = st ? st.deep + st.light + st.rem : 0;
  return (
    <div data-testid="sleep-card">
      <div className="sleep-head">
        <span className="sleep-label">
          Last night{sleep.manual ? ' · by hand' : ''}
        </span>
        <span className="sleep-hours">{fmtHoursMin(sleep.minutes)}</span>
      </div>
      {st && total > 0 && (
        <div className="sleep-stages" aria-label="Sleep stages">
          <span className="deep" style={{ flex: st.deep }} />
          <span className="rem" style={{ flex: st.rem }} />
          <span className="light" style={{ flex: st.light }} />
        </div>
      )}
      {sleep.startAt && sleep.endAt && (
        <p className="ready-muted" style={{ margin: '0.3rem 0 0' }}>
          {clock(sleep.startAt)} to {clock(sleep.endAt)}
          {st ? ` · deep ${fmtHoursMin(st.deep)}` : ''}
        </p>
      )}
      {sleep.napMinutes > 0 && (
        <p className="ready-muted" style={{ margin: '0.2rem 0 0' }}>
          + nap {fmtHoursMin(sleep.napMinutes)}
        </p>
      )}
    </div>
  );
}

function Breakdown({ readiness }: { readiness: Readiness }) {
  return (
    <details className="ready-how">
      <summary>How this is worked out</summary>
      <p className="ready-muted">
        Version {READINESS_VERSION}: a first guess, not from research. It
        compares last night&rsquo;s sleep, HRV and resting heart rate with your
        own last 28 days, adds your training form, and maps that to 0 to 100. It
        will be replaced when the evidence is in.
      </p>
      <ul className="ready-list">
        {readiness.components.map((c) => (
          <li key={c.key}>
            {c.label}: {Math.round(c.value * 10) / 10}
            {c.baseline !== null
              ? ` (usually ${Math.round(c.baseline * 10) / 10})`
              : ''}{' '}
            → {c.z > 0 ? '+' : ''}
            {c.z.toFixed(1)}
          </li>
        ))}
        {readiness.missing.map((m) => (
          <li key={m} className="ready-muted">
            Left out. {m}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ReadinessCard({
  readiness,
  sleep,
}: {
  readiness: Readiness;
  sleep: SleepNight | null;
}) {
  return (
    <section className="note-card ready-card" data-testid="readiness-card">
      <div className="ready-row">
        <Ring readiness={readiness} />
        <div className="ready-side">
          <span className="sleep-label">Readiness</span>
          <span className="ready-band">
            {readiness.band ? BAND_LABEL[readiness.band] : 'Not enough data'}
            <span className="ready-tag"> {READINESS_VERSION}</span>
          </span>
          <SleepSide sleep={sleep} />
        </div>
      </div>
      <Breakdown readiness={readiness} />
    </section>
  );
}
