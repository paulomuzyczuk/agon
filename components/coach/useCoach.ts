'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoachMessage, CoachThread } from '@/lib/coach';
import type { ModelStatus } from '@/lib/coachModels';

// Client state of the coach chat (MZY-661): the model list, the threads and the
// open thread. Every send names the model the athlete picked for THAT answer.

export interface ModelsResponse {
  models: ModelStatus[];
  invalid: string[];
  remoteUsage: { month: number; cap: number | null };
}

const POLL_MS = 3000;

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
      setThreads((await getJson<{ threads: CoachThread[] }>('/api/coach/threads')).threads);
    } catch {
      // the list is a convenience; the chat still works
    }
  }, []);
  const loadThread = useCallback(async (id: string) => {
    try {
      const body = await getJson<{ messages: CoachMessage[] }>(`/api/coach/threads/${id}`);
      if (alive.current) setMessages(body.messages);
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : 'could not load the thread');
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
      try {
        const res = await fetch('/api/coach/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ question, modelId, threadId: threadId ?? undefined }),
        });
        const body = (await res.json()) as { threadId?: string | null; messages?: CoachMessage[]; error?: string };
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
        if (alive.current) setSending(false);
      }
    },
    [threadId, loadThread, loadThreads, loadModels],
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

  return { models, threads, threadId, messages, sending, error, send, open, remove };
}
