'use client';

import { useEffect, useRef, useState } from 'react';
import { MAX_COACH_QUESTION_CHARS } from '@/lib/coach';
import type { ModelStatus } from '@/lib/coachModels';
import { MessageList } from './MessageList';
import { ModelPicker } from './ModelPicker';
import { ThreadList } from './ThreadList';
import { useCoach } from './useCoach';

// Coach (MZY-661, MZY-663): a chat with threads. Answers rest on the sports-science
// vault and may use your plan and recovery data; a proposed change is a card that
// applies only when you tap Apply. The model is chosen for EACH answer. The choice falls
// back to the local default after every send, so a remote model is never "left on".

const EMPTY =
  'Ask a sports-science question, or about your plan, recovery or food. Leonidas answers from the vault and cites its pages. He sees your plan, recovery and open illness or injury, and your nutrition when you ask about food. A change he suggests is a card: nothing changes until you tap Apply.';

/** The model for the next answer: what was picked while it is still usable, else the local default. */
function useModelChoice(models: ModelStatus[]) {
  const [picked, setPicked] = useState<string | null>(null);
  const def = models.find((m) => m.isDefault)?.id ?? null;
  const modelId =
    picked && models.some((m) => m.id === picked && m.available) ? picked : def;
  return {
    modelId,
    chosen: models.find((m) => m.id === modelId) ?? null,
    pick: setPicked,
    reset: () => setPicked(null),
  };
}

function Header({
  onThreads,
  onNew,
}: {
  onThreads: () => void;
  onNew: () => void;
}) {
  return (
    <div className="coach-head">
      <h1>Coach</h1>
      <div className="coach-head-actions">
        <button type="button" className="coach-link" onClick={onThreads}>
          Threads
        </button>
        <button type="button" className="coach-link" onClick={onNew}>
          New
        </button>
      </div>
    </div>
  );
}

function Composer({
  coach,
  choice,
  onSend,
}: {
  coach: ReturnType<typeof useCoach>;
  choice: ReturnType<typeof useModelChoice>;
  onSend: (question: string) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const canSend = !coach.sending && !!choice.chosen && text.trim().length >= 3;
  async function submit() {
    const question = text.trim();
    setText('');
    if (!(await onSend(question))) setText(question);
  }
  return (
    <div className="coach-composer">
      {coach.models && (
        <ModelPicker
          models={coach.models.models}
          selectedId={choice.modelId}
          onSelect={choice.pick}
          usage={coach.models.remoteUsage}
          disabled={coach.sending}
        />
      )}
      {coach.models && !choice.chosen && (
        <p className="coach-warn">
          No local model is available. Choose one to ask.
        </p>
      )}
      <div className="coach-input-row">
        <textarea
          value={text}
          rows={2}
          maxLength={MAX_COACH_QUESTION_CHARS}
          placeholder="Ask Leonidas…"
          aria-label="Question for Leonidas"
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          className="coach-send"
          disabled={!canSend}
          onClick={() => void submit()}
          aria-label="Send"
        >
          ↑
        </button>
      </div>
    </div>
  );
}

export function CoachScreen() {
  const coach = useCoach();
  const choice = useModelChoice(coach.models?.models ?? []);
  const [showThreads, setShowThreads] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [coach.messages.length, coach.sending]);

  async function send(question: string): Promise<boolean> {
    const modelId = choice.modelId;
    if (!modelId) return false;
    choice.reset(); // the next answer starts from the local default again
    return coach.send(question, modelId);
  }

  return (
    <>
      <Header
        onThreads={() => setShowThreads(true)}
        onNew={() => void coach.open(null)}
      />
      {showThreads && (
        <ThreadList
          threads={coach.threads}
          currentId={coach.threadId}
          onOpen={(id) => {
            void coach.open(id);
            setShowThreads(false);
          }}
          onDelete={(id) => void coach.remove(id)}
          onClose={() => setShowThreads(false)}
        />
      )}
      {coach.messages.length === 0 ? (
        <p className="coach-empty">{EMPTY}</p>
      ) : (
        <MessageList
          messages={coach.messages}
          deciding={coach.deciding}
          onDecide={(id, a) => void coach.decide(id, a)}
        />
      )}
      {coach.error && (
        <p className="coach-error" role="alert">
          {coach.error}
        </p>
      )}
      <div ref={endRef} />
      <Composer coach={coach} choice={choice} onSend={send} />
    </>
  );
}
