'use client';

import { useState } from 'react';
import type { ModelStatus } from '@/lib/coachModels';

// The per-answer model dropdown (MZY-661), like the Claude UI's. Local and remote
// are marked BEFORE choosing; a model that cannot answer is listed disabled with
// the reason. Presentational: the screen owns the selection.

export const modelName = (m: Pick<ModelStatus, 'model'>): string => m.model;
export const kindLabel = (
  m: Pick<ModelStatus, 'remote' | 'provider'>,
): string => (m.remote ? `Remote · ${m.provider}` : 'Local');

export function RemoteUsage({
  month,
  cap,
}: {
  month: number;
  cap: number | null;
}) {
  return (
    <p className="coach-usage" data-testid="remote-usage">
      Remote answers this month: {month}
      {cap !== null ? ` of ${cap}` : ' (no limit set)'}
    </p>
  );
}

function Option({
  m,
  selected,
  onPick,
}: {
  m: ModelStatus;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={`coach-model${selected ? ' on' : ''}`}
        disabled={!m.available}
        aria-pressed={selected}
        onClick={onPick}
        data-testid="model-option"
      >
        <span className="coach-model-name">{modelName(m)}</span>
        <span className={`coach-kind ${m.remote ? 'remote' : 'local'}`}>
          {kindLabel(m)}
        </span>
        {m.reason && <span className="coach-model-reason">{m.reason}</span>}
      </button>
    </li>
  );
}

export function ModelPicker({
  models,
  selectedId,
  onSelect,
  usage,
  disabled,
}: {
  models: ModelStatus[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  usage: { month: number; cap: number | null };
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = models.find((m) => m.id === selectedId) ?? null;
  return (
    <div className="coach-picker">
      <button
        type="button"
        className="coach-picker-btn"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        data-testid="model-button"
      >
        {selected ? (
          <>
            <span
              className={`coach-kind ${selected.remote ? 'remote' : 'local'}`}
            >
              {kindLabel(selected)}
            </span>
            <span className="coach-model-name">{modelName(selected)}</span>
          </>
        ) : (
          <span className="coach-model-name">Choose a model</span>
        )}
        <span aria-hidden>▾</span>
      </button>
      {open && (
        <div
          className="coach-sheet"
          role="listbox"
          aria-label="Model for the next answer"
        >
          <ul>
            {models.map((m) => (
              <Option
                key={m.id}
                m={m}
                selected={m.id === selectedId}
                onPick={() => {
                  onSelect(m.id);
                  setOpen(false);
                }}
              />
            ))}
          </ul>
          {models.length === 0 && (
            <p className="coach-note">No model is configured on the server.</p>
          )}
          <RemoteUsage {...usage} />
        </div>
      )}
      {selected?.remote && (
        <p className="coach-warn" data-testid="remote-warning">
          Remote: this question, the chat so far, the vault excerpts and a
          summary of your plan, recovery, training load and open illness or
          injury go to {selected.provider} for this answer only.
        </p>
      )}
    </div>
  );
}
