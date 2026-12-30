import { SOURCES_HEADING } from '@/lib/coachCopy';
import type { StoredGoalProposal, StoredMealProposal } from '@/lib/coachDiet';
import type {
  CoachProposalView,
  ProposalDecision,
  StoredPlanProposal,
  StoredProposal,
} from '@/lib/coachProposal';

// A change Leonidas proposes (MZY-663 plan, MZY-662 goal or meal). Static markup, like the rest of the
// transcript. Nothing happens until Apply is tapped; Not now discards the card. The
// conflict note comes from the server (open illness or injury), never from the model.

type Decided = Exclude<CoachProposalView['status'], 'pending'>;

const APPLIED: Record<StoredProposal['kind'], string> = {
  plan_adjustment: 'Applied. The calendar follows on the next sync.',
  nutrition_goal:
    'Applied. The goal is updated; a re-seed of the goals file will not undo it.',
  meal_item:
    'Applied. The usual meal is updated. The Agon Meals calendar is not changed.',
};

const statusText = (status: Decided, kind: StoredProposal['kind']): string =>
  status === 'applied'
    ? APPLIED[kind]
    : status === 'dismissed'
      ? 'Not now. Nothing was changed.'
      : 'This changed after it was proposed. Nothing was written.';

const kmText = (km: number | null) => (km === null ? 'no target' : `${km} km`);

function PlanChanges({ p }: { p: StoredPlanProposal }) {
  return (
    <ul className="coach-prop-changes">
      {p.patch.date && (
        <li data-testid="change-date">
          Day: {p.from.date} → {p.to.date}
        </li>
      )}
      {p.patch.targetDistanceKm !== undefined && (
        <li data-testid="change-distance">
          Distance: {kmText(p.from.targetDistanceKm)} →{' '}
          {kmText(p.to.targetDistanceKm)}
        </li>
      )}
      {p.patch.note && <li data-testid="change-note">Note: {p.patch.note}</li>}
    </ul>
  );
}

function DietChanges({ p }: { p: StoredGoalProposal | StoredMealProposal }) {
  if (p.kind === 'nutrition_goal')
    return (
      <ul className="coach-prop-changes">
        <li data-testid="change-goal">
          {p.goalKey}: {p.from} {p.unit} → {p.to} {p.unit}
        </li>
      </ul>
    );
  return (
    <ul className="coach-prop-changes">
      <li data-testid="change-meal">
        {p.action === 'swap' && p.from
          ? `Swap: ${p.from.foodName} × ${p.from.quantity} → ${p.to.foodName} × ${p.to.quantity}`
          : `Add: ${p.to.foodName} × ${p.to.quantity}`}
      </li>
    </ul>
  );
}

const titleOf = (p: StoredProposal): string => {
  if (p.kind === 'plan_adjustment')
    return `Proposed change · ${p.session.description || p.session.kind} · ${p.from.date}`;
  if (p.kind === 'nutrition_goal') return `Proposed goal · ${p.goalKey}`;
  return `Proposed meal change · ${p.item.templateName} · ${p.item.slot}`;
};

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
    <div
      className={`coach-prop ${view.status}`}
      data-testid="proposal"
      data-status={view.status}
    >
      <p className="coach-prop-title">{titleOf(p)}</p>
      {p.kind === 'plan_adjustment' ? (
        <PlanChanges p={p} />
      ) : (
        <DietChanges p={p} />
      )}
      <p className="coach-prop-reason">{p.reason}</p>
      {p.sources.length > 0 && (
        <div className="coach-sources" aria-label={SOURCES_HEADING}>
          <p className="coach-sources-title">{SOURCES_HEADING}</p>
          {p.sources.map((s) => (
            <p key={s} className="coach-source" data-testid="proposal-source">
              {s}
            </p>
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
          {statusText(view.status, p.kind)}
        </p>
      )}
    </div>
  );
}
