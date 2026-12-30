import type { GearMileageItem } from '@/lib/rideMarts';
import { gearMeta, groupGear, wearOf } from '@/lib/gear';

// The Gear page body (MZY-689, Figma "Agon · Sports", Section "Gear"): one card per item, grouped
// by category. The distance is the card's one Caprasimo number; brand and activity count are
// muted; a shoe has a thin wear bar against its replacement distance; due maintenance is an alert
// chip, shown only when something is due. Retired gear is collapsed under its own row. Presentational
// (no hooks), so it renders the same in tests and in the app; styles are the .gear-* rules.

function WearBar({ item }: { item: GearMileageItem }) {
  const wear = wearOf(item.totalKm, item.replaceAfterKm);
  if (!wear || item.replaceAfterKm === null) return null;
  return (
    <div className="gear-wear" data-testid="gear-wear">
      <div className="gear-wear-track" role="presentation">
        <div
          className={`gear-wear-fill gear-wear-${wear.state}`}
          style={{ width: `${wear.fillPercent.toFixed(1)}%` }}
        />
      </div>
      <span className="gear-wear-caption">
        {wear.percent}% of {item.replaceAfterKm} km
      </span>
    </div>
  );
}

function GearCard({ item }: { item: GearMileageItem }) {
  return (
    <div className="gear-card" data-testid="gear-card">
      <div className="gear-info">
        <p className="gear-name">{item.name}</p>
        <p className="gear-meta">
          {gearMeta(item.category, item.brand, item.activityCount)}
        </p>
        <WearBar item={item} />
        {item.dueMaintenanceTasks.length > 0 && (
          <span className="gear-due" data-testid="gear-due">
            <span className="gear-due-dot" aria-hidden />
            Due: {item.dueMaintenanceTasks.join(', ')}
          </span>
        )}
      </div>
      <p className="gear-km">
        <span className="gear-km-value">
          {item.totalKm === null ? '—' : Math.round(item.totalKm)}
        </span>
        <span className="gear-km-unit">km</span>
      </p>
    </div>
  );
}

export function GearList({ gear }: { gear: GearMileageItem[] }) {
  if (gear.length === 0) return <p className="muted">No gear yet.</p>;
  const { groups, retired } = groupGear(gear);
  return (
    <div className="gear-page">
      {groups.map((g) => (
        <section key={g.key} className="gear-group" aria-label={g.label}>
          <h2 className="gear-group-label">{g.label}</h2>
          {g.items.map((item) => (
            <GearCard key={item.gearId} item={item} />
          ))}
        </section>
      ))}
      {retired.length > 0 && (
        <details className="gear-retired" data-testid="gear-retired">
          <summary>
            <span>Retired gear ({retired.length})</span>
            <span className="gear-retired-action">Show</span>
          </summary>
          <div className="gear-group">
            {retired.map((item) => (
              <GearCard key={item.gearId} item={item} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
