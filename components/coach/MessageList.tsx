import type { CoachMessage } from '@/lib/coach';
import type { ProposalDecision } from '@/lib/coachProposal';
import { NO_SOURCE_NOTE, SOURCES_HEADING } from '@/lib/coachCopy';
import { ProposalCard } from './ProposalCard';

// The chat transcript (MZY-661). Static markup, so it renders the same in tests and
// in the app. Every reply names the model that wrote it, or says none did.

function Byline({ m }: { m: CoachMessage }) {
  if (m.outcome === 'vault_empty')
    return <p className="coach-by">Leonidas · no model used</p>;
  if (!m.modelId) return <p className="coach-by">Leonidas</p>;
  return (
    <p className="coach-by" data-testid="byline">
      Leonidas · {m.modelId} ·{' '}
      {m.remote ? `remote (${m.modelProvider})` : 'local'}
    </p>
  );
}

interface Decisions {
  deciding: string | null;
  onDecide?: (id: string, action: ProposalDecision) => void;
}

function Reply({ m, deciding, onDecide }: { m: CoachMessage } & Decisions) {
  if (m.outcome === 'pending')
    return (
      <div
        className="coach-msg bot"
        data-testid="reply-pending"
        aria-live="polite"
      >
        <Byline m={m} />
        <p className="coach-thinking">Thinking…</p>
      </div>
    );
  if (m.outcome === 'failed')
    return (
      <div className="coach-msg bot failed" data-testid="reply-failed">
        <Byline m={m} />
        <p>No answer: {m.error ?? 'the model did not answer'}.</p>
      </div>
    );
  return (
    <div
      className={`coach-msg bot${m.outcome === 'withheld' ? ' withheld' : ''}`}
      data-testid="reply"
    >
      <Byline m={m} />
      <p className="coach-text">{m.content}</p>
      {m.outcome === 'answered' &&
        (m.sources.length > 0 ? (
          <div className="coach-sources" aria-label={SOURCES_HEADING}>
            <p className="coach-sources-title">{SOURCES_HEADING}</p>
            {m.sources.map((s) => (
              <p key={s} className="coach-source" data-testid="source">
                {s}
              </p>
            ))}
          </div>
        ) : (
          <p className="coach-note">{NO_SOURCE_NOTE}</p>
        ))}
      {m.proposal && (
        <ProposalCard
          view={m.proposal}
          busy={deciding === m.proposal.id}
          onDecide={onDecide}
        />
      )}
    </div>
  );
}

export function MessageList({
  messages,
  deciding = null,
  onDecide,
}: { messages: CoachMessage[] } & Partial<Decisions>) {
  return (
    <div className="coach-list">
      {messages.map((m) =>
        m.role === 'user' ? (
          <div key={m.id} className="coach-msg me" data-testid="question">
            <p>{m.content}</p>
          </div>
        ) : (
          <Reply key={m.id} m={m} deciding={deciding} onDecide={onDecide} />
        ),
      )}
    </div>
  );
}
