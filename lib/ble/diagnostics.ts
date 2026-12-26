// On-device log of Bluetooth sensor connection attempts (MZY-518). The page
// only ever showed the last error and lost it on navigation, so a flaky
// pairing left nothing to learn from. This keeps a short ring buffer in
// localStorage (the Android WebView keeps it across restarts), shown and
// copyable on /record. Plain TS, storage injected, unit-tested.

export type BleLogStep =
  | 'pick' // the device was chosen in the picker
  | 'connect' // one connection attempt
  | 'subscribe' // enabling notifications after a connection
  | 'connected' // ready: connected and subscribed
  | 'identify' // first frame: speed vs cadence role known
  | 'drop' // the link dropped without us asking
  | 'give_up'; // every retry failed

export interface BleLogEntry {
  /** Epoch ms. */
  at: number;
  /** Device name (or id) the entry is about. */
  sensor: string;
  step: BleLogStep;
  ok: boolean;
  /** 1-based connection attempt, for `connect`. */
  attempt?: number;
  /** How long the step took. */
  ms?: number;
  detail?: string;
}

export type BleLogInput = Omit<BleLogEntry, 'at'>;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface BleLog {
  add(entry: BleLogInput): void;
  list(): BleLogEntry[];
  clear(): void;
  /** Calls `fn` after every change; returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
}

export const BLE_LOG_KEY = 'agon.ble-log.v1';
export const BLE_LOG_CAP = 200;

const isEntry = (e: unknown): e is BleLogEntry =>
  typeof e === 'object' &&
  e !== null &&
  typeof (e as BleLogEntry).at === 'number' &&
  typeof (e as BleLogEntry).sensor === 'string' &&
  typeof (e as BleLogEntry).step === 'string' &&
  typeof (e as BleLogEntry).ok === 'boolean';

function read(storage: StorageLike | null): BleLogEntry[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(BLE_LOG_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return []; // corrupt or unavailable: start over, never break pairing
  }
}

export function createBleLog(
  storage: StorageLike | null,
  now: () => number = Date.now,
  cap: number = BLE_LOG_CAP,
): BleLog {
  const listeners = new Set<() => void>();
  let memory = read(storage);

  const persist = () => {
    try {
      storage?.setItem(BLE_LOG_KEY, JSON.stringify(memory));
    } catch {
      // quota/private mode: keep the in-memory copy for this session
    }
    listeners.forEach((fn) => fn());
  };

  return {
    add(entry) {
      memory = [...memory, { ...entry, at: now() }].slice(-cap);
      persist();
    },
    list: () => memory,
    clear() {
      memory = [];
      try {
        storage?.removeItem(BLE_LOG_KEY);
      } catch {
        // nothing to clean up
      }
      listeners.forEach((fn) => fn());
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

/** One line per entry, oldest first, for the panel and for copy-paste. */
export function formatBleLog(
  entries: BleLogEntry[],
  timeZone?: string,
): string {
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  });
  return entries
    .map((e) =>
      [
        time.format(new Date(e.at)),
        e.sensor,
        e.step + (e.attempt ? ` #${e.attempt}` : ''),
        e.ok ? 'ok' : 'FAILED',
        e.ms != null ? `${e.ms} ms` : '',
        e.detail ?? '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
    .join('\n');
}

let shared: BleLog | null = null;

/** The recorder's log, backed by localStorage where there is one. */
export function getBleLog(): BleLog {
  shared ??= createBleLog(
    typeof window === 'undefined' ? null : window.localStorage,
  );
  return shared;
}
