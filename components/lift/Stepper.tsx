'use client';

import { useRef } from 'react';

// ± stepper for weight and reps (MZY-524): a tap steps by `step`, a long press
// by `longStep` (decision 7: ±1 kg, long-press ±2.5), and the number itself is
// a field the athlete can type into.

interface Props {
  label: string;
  unit?: string;
  value: number;
  onChange: (v: number) => void;
  step: number;
  longStep: number;
  min?: number;
  decimals?: number;
}

const LONG_PRESS_MS = 450;

export function Stepper({
  label,
  unit,
  value,
  onChange,
  step,
  longStep,
  min = 0,
  decimals = 0,
}: Props) {
  const timer = useRef<number | null>(null);
  const long = useRef(false);
  const clamp = (v: number) => Math.max(min, Math.round(v * 100) / 100);

  const press = (dir: 1 | -1) => {
    long.current = false;
    timer.current = window.setTimeout(() => {
      long.current = true;
      onChange(clamp(value + dir * longStep));
    }, LONG_PRESS_MS);
  };
  const release = (dir: 1 | -1) => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
    if (!long.current) onChange(clamp(value + dir * step));
    long.current = false;
  };
  const cancel = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
    long.current = true; // a drag off the button is neither a tap nor a step
  };

  const btn = (dir: 1 | -1, text: string, name: string) => (
    <button
      type="button"
      aria-label={`${name} ${label.toLowerCase()}`}
      onPointerDown={() => press(dir)}
      onPointerUp={() => release(dir)}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      {text}
    </button>
  );

  return (
    <div className="stepper">
      <label>{label}</label>
      <div className="row">
        {btn(-1, '−', 'Decrease')}
        <span className="val">
          <input
            inputMode="decimal"
            aria-label={label}
            value={
              Number.isInteger(value) ? String(value) : value.toFixed(decimals)
            }
            onChange={(e) => {
              const v = Number(e.target.value.replace(',', '.'));
              if (Number.isFinite(v)) onChange(clamp(v));
            }}
            onFocus={(e) => e.target.select()}
          />
          {unit && <span className="unit">{unit}</span>}
        </span>
        {btn(1, '+', 'Increase')}
      </div>
    </div>
  );
}
