import type { CoachProposalView, ProposalDecision } from '@/lib/coachProposal';

// A change Leonidas proposes to the plan (MZY-663). Static markup, like the rest of the
// transcript. Nothing happens until Apply is tapped; Not now discards the card. The
// conflict note comes from the server (open illness or injury), never from the model.

const STATUS_TEXT: Record<Exclude<CoachProposalView['status'], 'pending'>, string> = {
  applied: 'Applied. The calendar follows on the next sync.',
  dismissed: 'Not now. Nothing was changed.',
  stale: 'The session changed after this was proposed. Nothing was written.',
};

const kmText = (km: number | null) => (km === null ? 'no target' : `${km} km`);

function Changes({ view }: { view: CoachProposalView }) {
  const { from, to, patch } = view.proposal;
  return (
    <ul className="coach-prop-changes">
      {patch.date && (
        <li data-testid="change-date">
          Day: {from.date} → {to.date}
        </li>
      )}
      {patch.targetDistanceKm !== undefined && (
        <li data-testid="change-distance">
          Distance: {kmText(from.targetDistanceKm)} → {kmText(to.targetDistanceKm)}
        </li>
      )}
      {patch.note && <li data-testid="change-note">Note: {patch.note}</li>}
    </ul>
  );
}

export function ProposalCard({
  view,
  busy = false,
  onDecide,
}: {
  view: CoachProposalView;
  busy?: boolean;
  onDecide?: (id: string, action: ProposalDecision) => void;
}) {
  const p = view.proposal;
  return (
    <div className={`coach-prop ${view.status}`} data-testid="proposal" data-status={view.status}>
      <p className="coach-prop-title">Proposed change · {p.session.description || p.session.kind}</p>
      <Changes view={view} />
      <p className="coach-prop-reason">{p.reason}</p>
      {p.sources.length > 0 && (
        <div className="coach-sources" aria-label="Vault pages cited for this change">
          {p.sources.map((s) => (
            <span key={s} className="coach-source" data-testid="proposal-source">
              {s}
            </span>
          ))}
        </div>
      )}
      {p.conflict && (
        <p className="coach-warn" data-testid="proposal-conflict">
          {p.conflict}
        </p>
      )}
      {view.status === 'pending' ? (
        <div className="coach-prop-actions">
          <button
            type="button"
            className="coach-apply"
            disabled={busy || !onDecide}
            onClick={() => onDecide?.(view.id, 'apply')}
          >
            Apply
          </button>
          <button
            type="button"
            className="coach-link"
            disabled={busy || !onDecide}
            onClick={() => onDecide?.(view.id, 'dismiss')}
          >
            Not now
          </button>
        </div>
      ) : (
        <p className="coach-note" data-testid="proposal-status">
          {STATUS_TEXT[view.status]}
        </p>
      )}
    </div>
  );
}
