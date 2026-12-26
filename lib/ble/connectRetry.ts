import {
  BleCancelledError,
  BlePermissionError,
  errorMessage,
  type BleDeviceRef,
  type BleTransport,
} from './transport';
import type { BleLogInput } from './diagnostics';

// Connect to a sensor, retrying a timed-out or refused attempt (MZY-518).
// Cycling sensors often miss the first connection: they stop advertising for a
// moment after the picker closes, or wake only when the wheel/crank turns, so a
// second try a second later usually works. Each retry first closes the half-open
// link, which on Android would otherwise keep the next attempt waiting.

export interface RetryOptions {
  /** Total tries, first one included. */
  attempts?: number;
  /** Wait before try 2, 3, …; the last value repeats. */
  delaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Where every attempt is written (the on-device diagnostics log). */
  log?: (entry: BleLogInput) => void;
  /** Called before each try — drives the "try 2 of 3" status. */
  onAttempt?: (attempt: number, of: number) => void;
}

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_DELAYS_MS = [1500, 3000];

/** A denied permission or a dismissed picker will not get better by retrying. */
export const isRetryable = (err: unknown): boolean =>
  !(err instanceof BleCancelledError || err instanceof BlePermissionError);

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function withDefaults(opts: RetryOptions) {
  return {
    attempts: opts.attempts ?? DEFAULT_ATTEMPTS,
    delays: opts.delaysMs ?? DEFAULT_DELAYS_MS,
    sleep: opts.sleep ?? realSleep,
    now: opts.now ?? Date.now,
  };
}

export async function connectWithRetry(
  transport: BleTransport,
  device: BleDeviceRef,
  onDisconnected: () => void,
  opts: RetryOptions = {},
): Promise<void> {
  const { attempts, delays, sleep, now } = withDefaults(opts);
  const sensor = device.name ?? device.id;

  for (let attempt = 1; ; attempt++) {
    opts.onAttempt?.(attempt, attempts);
    const started = now();
    try {
      await transport.connect(device, onDisconnected);
      opts.log?.({
        sensor,
        step: 'connect',
        ok: true,
        attempt,
        ms: now() - started,
      });
      return;
    } catch (err) {
      const detail = errorMessage(err);
      opts.log?.({
        sensor,
        step: 'connect',
        ok: false,
        attempt,
        ms: now() - started,
        detail,
      });
      if (!isRetryable(err)) throw err;
      if (attempt >= attempts) {
        opts.log?.({ sensor, step: 'give_up', ok: false, attempt, detail });
        throw new Error(`${detail} (after ${attempts} tries)`);
      }
      await transport.disconnect(device); // clear the half-open link
      await sleep(delays[Math.min(attempt - 1, delays.length - 1)] ?? 0);
    }
  }
}
