// Rest timer maths (MZY-523). A rest is two wall-clock instants, never a
// counter: the display re-derives everything from `now`, so a phone that slept
// for five minutes (the WebView freezes timers about a minute after screen-off,
// see .claude/rules/live-recording.md) shows the right time on wake-up. Pure.

export interface Rest {
  /** When the rest began (ms since epoch) — the actual rest is measured from the set's completion elsewhere. */
  startedAt: number;
  /** When it reaches zero (ms since epoch); moved by adjust(). */
  endsAt: number;
}

export const ADJUST_STEP_MS = 15_000;
/** One blink = hidden phase + visible phase, each this long. */
export const BLINK_PHASE_MS = 400;
export const BLINK_COUNT = 3;
const BLINK_TOTAL_MS = BLINK_PHASE_MS * 2 * BLINK_COUNT;

export function startRest(now: number, durationS: number): Rest {
  return { startedAt: now, endsAt: now + Math.max(0, durationS) * 1000 };
}

/** Milliseconds left; negative once the rest is over. */
export function signedRemainingMs(rest: Rest, now: number): number {
  return rest.endsAt - now;
}

/** Milliseconds left, floored at zero. */
export function remainingMs(rest: Rest, now: number): number {
  return Math.max(0, rest.endsAt - now);
}

/** Milliseconds since the timer hit zero (0 while still counting down). */
export function overrunMs(rest: Rest, now: number): number {
  return Math.max(0, now - rest.endsAt);
}

/** Move the end by ±delta (the ±15 s buttons); never before the start. */
export function adjust<T extends Rest>(rest: T, deltaMs: number): T {
  return { ...rest, endsAt: Math.max(rest.startedAt, rest.endsAt + deltaMs) };
}

/**
 * Whether the digits are shown, `msSinceZero` after the timer reached zero.
 * Three blinks: the first 2.4 s alternate hidden/visible in 400 ms phases
 * (hidden, visible, hidden, visible, hidden, visible), then solid. Display
 * only — no sound, no vibration, no flash of the whole screen (decision 6).
 * Before zero (negative input) the digits are simply shown.
 */
export function blinkVisible(msSinceZero: number): boolean {
  if (msSinceZero < 0 || msSinceZero >= BLINK_TOTAL_MS) return true;
  return Math.floor(msSinceZero / BLINK_PHASE_MS) % 2 === 1;
}

export type RestPhase = 'counting' | 'blinking' | 'overrun';

export interface RestView {
  phase: RestPhase;
  /** "1:23" while counting down, "0:00" while blinking, "+0:12" afterwards. */
  text: string;
  visible: boolean;
}

function clock(totalMs: number): string {
  const s = Math.floor(totalMs / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Everything the rest screen draws, from the rest and the current time. */
export function restView(rest: Rest, nowMs: number): RestView {
  // A render can carry a clock tick from just before the rest began: never show more than was prescribed.
  const now = Math.max(nowMs, rest.startedAt);
  const left = signedRemainingMs(rest, now);
  if (left > 0)
    // Round up so the last second reads 0:01, not 0:00 (which means "over").
    return {
      phase: 'counting',
      text: clock(Math.ceil(left / 1000) * 1000),
      visible: true,
    };
  const over = overrunMs(rest, now);
  if (over < BLINK_TOTAL_MS)
    return { phase: 'blinking', text: '0:00', visible: blinkVisible(over) };
  return { phase: 'overrun', text: `+${clock(over)}`, visible: true };
}
