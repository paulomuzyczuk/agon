'use client';

import { useState } from 'react';

export function SwapForm({
  current,
  onSwap,
  onCancel,
}: {
  current: string;
  onSwap: (to: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const ok = name.trim().length > 0 && name.trim() !== current;
  return (
    <form
      className="lift-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSwap(name.trim());
      }}
    >
      <label className="small" htmlFor="swap-name">
        Swap {current} for
      </label>
      <input
        id="swap-name"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Exercise name"
        style={{
          width: '100%',
          margin: '8px 0',
          padding: 10,
          borderRadius: 8,
          border: '1px solid var(--border)',
          background: 'var(--bg)',
          color: 'var(--text)',
        }}
      />
      <button className="btn" disabled={!ok}>
        Swap
      </button>
      <button type="button" className="link-btn" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}
