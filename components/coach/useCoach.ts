'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoachMessage, CoachThread } from '@/lib/coach';
import type { ModelStatus } from '@/lib/coachModels';
import type { CoachProposalView, ProposalDecision } from '@/lib/coachProposal';

// Client state of the coach chat (MZY-661): the model list, the threads and the
// open thread. Every send names the model the athlete picked for THAT answer.

export interface ModelsResponse {
  models: ModelStatus[];
  invalid: string[];
  remoteUsage: { month: number; cap: number | null };
}

const POLL_MS = 3000;

/** What the screen shows from the moment of the tap until the server answers: the question and a pending reply. */
export function optimisticPair(
  question: string,
  model: ModelStatus | undefined,
): CoachMessage[] {
  const base = {
    sources: [],
    error: null,
    createdAt: new Date().toISOString(),
    proposal: null,
  };
  return [
    {
      ...base,
      id: 'local-question',
      role: 'user',
      content: question,
      outcome: null,
      modelProvider: null,
      modelId: null,
      remote: null,
    },
    {
      ...base,
      id: 'local-reply',
      role: 'assistant',
      content: '',
      outcome: 'pending',
      modelProvider: model?.provider ?? null,
      modelId: model?.model ?? null,
      remote: model?.remote ?? null,
    },
  ];
}

/** The device's own calendar date, so "today" never depends on the server's time zone. */
const localDate = (): string => new Date().toLocaleDateString('en-CA');

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function useCoach() {
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [threads, setThreads] = useState<CoachThread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<CoachMessage[]>([]);
  const alive = useRef(true);

  const loadModels = useCallback(async () => {
    try {
      setModels(await getJson<ModelsResponse>('/api/coach/models'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'could not load the models');
    }
  }, []);
  const loadThreads = useCallback(async () => {
    try {
      setThreads(
        (await getJson<{ threads: CoachThread[] }>('/api/coach/threads'))
          .threads,
      );
    } catch {
      // the list is a convenience; the chat still works
    }
  }, []);
  const loadThread = useCallback(async (id: string) => {
    try {
      const body = await getJson<{ messages: CoachMessage[] }>(
        `/api/coach/threads/${id}`,
      );
      if (alive.current) setMessages(body.messages);
    } catch (e) {
      if (alive.current)
        setError(e instanceof Error ? e.message : 'could not load the thread');
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void loadModels();
    void loadThreads();
    return () => {
      alive.current = false;
    };
  }, [loadModels, loadThreads]);

  // A reply can outlive the request (the app was backgrounded): keep reloading while one is pending.
  const pending = messages.some((m) => m.outcome === 'pending');
  useEffect(() => {
    if (!pending || !threadId) return;
    const t = setInterval(() => void loadThread(threadId), POLL_MS);
    return () => clearInterval(t);
  }, [pending, threadId, loadThread]);

  const send = useCallback(
    async (question: string, modelId: string) => {
      setSending(true);
      setError(null);
      // Show the question and "Thinking…" now: a local model can take over a minute to load.
      setOptimistic(
        optimisticPair(
          question,
          models?.models.find((m) => m.id === modelId),
        ),
      );
      try {
        const res = await fetch('/api/coach/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            question,
            modelId,
            threadId: threadId ?? undefined,
            date: localDate(),
          }),
        });
        const body = (await res.json()) as {
          threadId?: string | null;
          messages?: CoachMessage[];
          error?: string;
        };
        if (body.threadId) {
          setThreadId(body.threadId);
          await loadThread(body.threadId);
        }
        if (!res.ok) setError(body.error ?? `HTTP ${res.status}`);
        else if (body.messages) setMessages(body.messages);
        void loadThreads();
        void loadModels(); // the remote count changed
        return res.ok;
      } catch {
        setError('the connection dropped; the answer may still arrive');
        if (threadId) void loadThread(threadId);
        return false;
      } finally {
        if (alive.current) {
          setSending(false);
          setOptimistic([]);
        }
      }
    },
    [threadId, models, loadThread, loadThreads, loadModels],
  );

  // Apply or Not now on a proposal card. The server answers with the stored result, so a
  // second tap or a retry shows the same card; a refusal (stale, already decided) reloads it.
  const decide = useCallback(
    async (id: string, action: ProposalDecision) => {
      setDeciding(id);
      setError(null);
      try {
        const res = await fetch(`/api/coach/proposals/${id}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action }),
        });
        const body = (await res.json()) as {
          proposal?: CoachProposalView;
          error?: string;
        };
        if (!res.ok) setError(body.error ?? `HTTP ${res.status}`);
        if (res.ok && body.proposal) {
          const updated = body.proposal;
          setMessages((ms) =>
            ms.map((m) =>
              m.proposal?.id === id ? { ...m, proposal: updated } : m,
            ),
          );
        } else if (threadId) await loadThread(threadId);
      } catch {
        setError(
          'the connection dropped; reload the thread to see whether it was applied',
        );
      } finally {
        if (alive.current) setDeciding(null);
      }
    },
    [threadId, loadThread],
  );

  const open = useCallback(
    async (id: string | null) => {
      setError(null);
      setThreadId(id);
      setMessages([]);
      if (id) await loadThread(id);
    },
    [loadThread],
  );

  const remove = useCallback(
    async (id: string) => {
      await fetch(`/api/coach/threads/${id}`, { method: 'DELETE' });
      if (id === threadId) await open(null);
      await loadThreads();
    },
    [threadId, open, loadThreads],
  );

  return {
    models,
    threads,
    threadId,
    messages: [...messages, ...optimistic],
    sending,
    deciding,
    error,
    send,
    open,
    remove,
    decide,
  };
}
