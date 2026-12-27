'use client';

const VALUES = [6, 7, 8, 9, 10];

export function RpeRow({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <div className="rpe-row">
      <span>RPE</span>
      {VALUES.map((v) => (
        <button
          key={v}
          type="button"
          className={v === value ? 'on' : ''}
          aria-pressed={v === value}
          onClick={() => onChange(v === value ? null : v)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
