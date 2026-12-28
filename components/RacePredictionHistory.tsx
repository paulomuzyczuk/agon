'use client';

import { useEffect, useState } from 'react';
import {
  fmtDuration,
  fmtSignedDuration,
  type HistorySeries,
  type RacePredictionHistoryResponse,
} from '@/lib/racePredictionHistory';

// Weekly history of the race predictions (MZY-645): per distance the predicted time per
// week as a small trend line with its band, plus the change since last week and since
// four weeks ago, and the raw weekly table underneath. Faster is higher on the line.
// Hollow points were reconstructed afterwards from the efforts known at the time.

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; series: HistorySeries[] };

const W = 140;
const H = 40;
const PAD = 4;

function Sparkline({ s }: { s: HistorySeries }) {
  const pts = s.points;
  const lo = Math.min(...pts.map((p) => p.lowS));
  const hi = Math.max(...pts.map((p) => p.highS));
  const span = hi - lo || 1;
  const x = (i: number) =>
    pts.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (pts.length - 1);
  const y = (t: number) => PAD + ((t - lo) / span) * (H - 2 * PAD); // slower = lower
  const band =
    pts.map((p, i) => `${x(i)},${y(p.lowS)}`).join(' ') +
    ' ' +
    [...pts]
      .map((p, i) => [p, i] as const)
      .reverse()
      .map(([p, i]) => `${x(i)},${y(p.highS)}`)
      .join(' ');
  const line = pts.map((p, i) => `${x(i)},${y(p.predictedS)}`).join(' ');
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      role="img"
      aria-label={`${s.label} predicted time by week`}
    >
      {pts.length > 1 && <polygon points={band} fill="var(--raised)" />}
      {pts.length > 1 && (
        <polyline
          points={line}
          fill="none"
          stroke="var(--accent-hi)"
          strokeWidth={2}
        />
      )}
      {pts.map((p, i) => (
        <circle
          key={p.date}
          cx={x(i)}
          cy={y(p.predictedS)}
          r={2.5}
          fill={p.reconstructed ? 'var(--bg)' : 'var(--accent-hi)'}
          stroke="var(--accent-hi)"
          strokeWidth={1.5}
        />
      ))}
    </svg>
  );
}

function Change({ label, value }: { label: string; value: number | null }) {
  if (value === null)
    return <span className="muted small">{label}: no snapshot yet</span>;
  const better = value < 0;
  const colour =
    value === 0
      ? 'var(--muted)'
      : better
        ? 'var(--sage-hi)'
        : 'var(--alert-hi)';
  return (
    <span className="small">
      {label}:{' '}
      <strong style={{ color: colour }}>{fmtSignedDuration(value)}</strong>
    </span>
  );
}

export function RacePredictionHistory() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let live = true;
    fetch('/api/race-predictions/history?weeks=26')
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<RacePredictionHistoryResponse>;
      })
      .then((d) => live && setState({ kind: 'ready', series: d.series }))
      .catch(() => live && setState({ kind: 'error' }));
    return () => {
      live = false;
    };
  }, []);

  if (state.kind === 'loading') return null;
  if (state.kind === 'error')
    return (
      <p className="muted small">The weekly history could not be loaded.</p>
    );
  if (state.series.length === 0)
    return (
      <section className="card" style={{ marginTop: '1rem' }}>
        <h2 style={{ marginTop: 0 }}>Week by week</h2>
        <p className="muted">
          No weekly snapshot yet. The first one is taken by the next daily sync;
          each Monday adds another.
        </p>
      </section>
    );

  const dates = [
    ...new Set(state.series.flatMap((s) => s.points.map((p) => p.date))),
  ]
    .sort()
    .reverse();
  const cell = (s: HistorySeries, d: string) =>
    s.points.find((p) => p.date === d);
  return (
    <section className="card" style={{ marginTop: '1rem' }}>
      <h2 style={{ marginTop: 0 }}>Week by week</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        What was predicted at the start of each week. Faster is higher; the
        shaded area is the band. Hollow points were recomputed later from the
        efforts known at the time.
      </p>
      <ul
        style={{
          listStyle: 'none',
          padding: 0,
          margin: 0,
          display: 'grid',
          gap: '0.9rem',
        }}
      >
        {state.series.map((s) => (
          <li
            key={s.label}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.8rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: '6.5rem' }}>
              <div style={{ fontWeight: 700 }}>{s.label}</div>
              <div>{fmtDuration(s.latest.predictedS)}</div>
            </div>
            <Sparkline s={s} />
            <div style={{ display: 'grid', gap: '0.15rem' }}>
              <Change label="vs last week" value={s.changeVsLastWeekS} />
              <Change label="vs 4 weeks ago" value={s.changeVs4WeeksS} />
              {s.extrapolated && (
                <span className="muted small">extrapolated, rough guide</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <details style={{ marginTop: '1rem' }}>
        <summary>Weekly snapshots</summary>
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              borderCollapse: 'collapse',
              fontSize: '0.85rem',
              marginTop: '0.5rem',
            }}
          >
            <thead>
              <tr>
                <th style={{ textAlign: 'left', paddingRight: '1rem' }}>
                  Week of
                </th>
                {state.series.map((s) => (
                  <th
                    key={s.label}
                    style={{ textAlign: 'right', padding: '0 0.5rem' }}
                  >
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dates.map((d) => (
                <tr key={d}>
                  <td style={{ paddingRight: '1rem' }}>{d}</td>
                  {state.series.map((s) => {
                    const p = cell(s, d);
                    return (
                      <td
                        key={s.label}
                        style={{ textAlign: 'right', padding: '0 0.5rem' }}
                      >
                        {p
                          ? `${fmtDuration(p.predictedS)}${p.reconstructed ? '*' : ''}`
                          : '—'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            * reconstructed from the efforts known at the time
          </p>
        </div>
      </details>
    </section>
  );
}
