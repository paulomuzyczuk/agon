'use client';

import { useState, useSyncExternalStore } from 'react';
import { formatBleLog, getBleLog, type BleLogEntry } from '@/lib/ble';

// "Sensor log" on /record (MZY-518): the connection attempts of the cycling
// sensors, kept on the device so a failed pairing can be looked at later and
// pasted into a bug report. Collapsed until opened; empty until a sensor is
// paired.

const NO_ENTRIES: BleLogEntry[] = [];

export function BleLogPanel({ timeZone }: { timeZone?: string }) {
  const log = getBleLog();
  const entries = useSyncExternalStore(
    log.subscribe,
    log.list,
    () => NO_ENTRIES,
  );
  const [copied, setCopied] = useState(false);
  if (entries.length === 0) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(formatBleLog(entries, timeZone));
      setCopied(true);
    } catch {
      setCopied(false); // no clipboard permission: the text is on screen
    }
  }

  return (
    <details style={{ marginTop: '0.75rem' }}>
      <summary className="hr-status">Sensor log ({entries.length})</summary>
      <pre
        className="hr-status"
        style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem' }}
      >
        {formatBleLog([...entries].reverse(), timeZone)}
      </pre>
      <div className="hr-actions">
        <button className="nt-btn-ghost" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button className="nt-btn-ghost" onClick={() => log.clear()}>
          Clear
        </button>
      </div>
    </details>
  );
}
