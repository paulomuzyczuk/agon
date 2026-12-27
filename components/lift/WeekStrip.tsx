import type { WeekDay } from '@/lib/lifting/history';

export function WeekStrip({ days }: { days: WeekDay[] }) {
  return (
    <div className="lift-card week">
      {days.map((d) => (
        <div key={d.date} className="day">
          {d.initial}
          <div className={`dot ${d.state}`}>
            {d.state === 'done' ? '✓' : (d.code ?? '·')}
          </div>
        </div>
      ))}
    </div>
  );
}
