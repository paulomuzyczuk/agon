'use client';

import { useRef, useState } from 'react';
import { localDateISO } from '@/lib/lifting/localDate';
import { MAX_QUESTION_CHARS } from '@/lib/ask';

// "Ask Agon" (MZY-635): one question, one grounded answer from the local model
// on the tower. Plain text only (nothing the model returns is ever rendered as
// HTML) and nothing is stored on the device.

type State =
  | { kind: 'idle' }
  | { kind: 'asking' }
  | { kind: 'answer'; answer: string; sources: string[]; model: string }
  | { kind: 'error'; message: string };

const ERRORS: Record<number, string> = {
  401: 'Please sign in again.',
  503: 'The model on the tower is not reachable right now. Try again in a minute.',
  502: 'I could not make sense of the model’s answer. Try asking in other words.',
};

export function AskAgon() {
  const [question, setQuestion] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const inflight = useRef<AbortController | null>(null);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (q.length < 3 || state.kind === 'asking') return;
    inflight.current?.abort();
    const ctl = new AbortController();
    inflight.current = ctl;
    setState({ kind: 'asking' });
    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: q, date: localDateISO() }),
        signal: ctl.signal,
      });
      if (!res.ok) {
        setState({
          kind: 'error',
          message: ERRORS[res.status] ?? 'Something went wrong. Try again.',
        });
        return;
      }
      const data = (await res.json()) as {
        answer: string;
        sources: string[];
        model: string;
      };
      setState({ kind: 'answer', ...data });
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setState({
        kind: 'error',
        message: navigator.onLine
          ? 'Could not reach the server.'
          : 'You are offline. Asking needs a connection to your tower.',
      });
    }
  }

  const asking = state.kind === 'asking';
  return (
    <section className="ask" aria-label="Ask Agon">
      <form className="ask-form" onSubmit={ask}>
        <input
          className="ask-input"
          type="text"
          inputMode="text"
          enterKeyHint="send"
          placeholder="Ask Agon about today…"
          aria-label="Your question"
          maxLength={MAX_QUESTION_CHARS}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={asking}
        />
        <button
          className="ask-send"
          type="submit"
          aria-label="Ask"
          disabled={asking || question.trim().length < 3}
        >
          ↑
        </button>
      </form>
      {asking && (
        <p className="ask-note" role="status">
          Thinking on your tower…
        </p>
      )}
      {state.kind === 'error' && (
        <p className="ask-note ask-error" role="alert">
          {state.message}
        </p>
      )}
      {state.kind === 'answer' && (
        <div className="ask-answer" role="status">
          <p>{state.answer}</p>
          {state.sources.length > 0 && (
            <ul className="ask-sources" aria-label="Sources">
              {state.sources.map((s) => (
                <li key={s}>{s.replace(/^\[|\]$/g, '')}</li>
              ))}
            </ul>
          )}
          <p className="ask-note">
            Answered by {state.model} on your tower. A guide, not medical
            advice.
          </p>
        </div>
      )}
    </section>
  );
}
