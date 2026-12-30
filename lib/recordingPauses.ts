// Pause/resume for the live recorder (MZY-515). Pure helpers over the pause
// intervals a recording header carries — the recorder, the Save path and the
// server flush all read pauses through here so they agree on what "active"
// time and "one continuous track" mean.
//
// Model: a pause is [startMs, endMs); endMs null = still paused. While paused
// the recorder writes NO samples (athlete's choice, MZY-515), so a pause shows
// as a gap in time_s, exactly like the hand-merged 2026-12-25 runs. Duration
// excludes pauses; GPS distance is counted per active segment, so the jump
// from where the pause began to where it ended adds nothing.

export interface PauseInterval {
  startMs: number;
  /** Epoch ms the pause ended; null while it is still open. */
  endMs: number | null;
}

export interface ClosedPause {
  startMs: number;
  endMs: number;
}

/**
 * Pauses clamped to the recording [startedAt, endedAt], an open one ending at
 * `endedAt`, empty/invalid ones dropped, overlaps merged, oldest first.
 * Tolerant on purpose: a killed app leaves an open pause after the last sample.
 */
export function normalizePauses(
  pauses: readonly PauseInterval[] | undefined,
  startedAt: number,
  endedAt: number,
): ClosedPause[] {
  const clamped = (pauses ?? [])
    .map((p) => ({
      startMs: Math.max(p.startMs, startedAt),
      endMs: Math.min(p.endMs ?? endedAt, endedAt),
    }))
    .filter((p) => Number.isFinite(p.startMs) && p.endMs > p.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  const merged: ClosedPause[] = [];
  for (const p of clamped) {
    const last = merged.at(-1);
    if (last && p.startMs <= last.endMs)
      last.endMs = Math.max(last.endMs, p.endMs);
    else merged.push({ ...p });
  }
  return merged;
}

/** Total paused time (ms) inside [startedAt, endedAt]. */
export function pausedMs(
  pauses: readonly PauseInterval[] | undefined,
  startedAt: number,
  endedAt: number,
): number {
  return normalizePauses(pauses, startedAt, endedAt).reduce(
    (sum, p) => sum + (p.endMs - p.startMs),
    0,
  );
}

/** Duration in whole seconds with pauses excluded; at least 1 (the column is CHECK > 0). */
export function activeDurationS(
  startedAt: number,
  endedAt: number,
  pauses: readonly PauseInterval[] | undefined,
): number {
  const activeMs = endedAt - startedAt - pausedMs(pauses, startedAt, endedAt);
  return Math.max(1, Math.round(activeMs / 1000));
}

/** Active (unpaused) ms from `startedAt` to `tMs` — the live clock and split basis. */
export function activeMsAt(
  startedAt: number,
  pauses: readonly PauseInterval[] | undefined,
  tMs: number,
): number {
  return Math.max(0, tMs - startedAt - pausedMs(pauses, startedAt, tMs));
}

/** Whether the recording is paused right now (its last pause is still open). */
export function isOpenPause(
  pauses: readonly PauseInterval[] | undefined,
): boolean {
  return pauses?.at(-1)?.endMs === null;
}

/**
 * Which active segment a timestamp belongs to: the number of pauses that ended
 * at or before it. A fix inside a pause (none should exist) joins the
 * segment before it.
 */
export function segmentIndexAt(
  pauses: readonly ClosedPause[],
  tMs: number,
): number {
  let n = 0;
  for (const p of pauses) if (p.endMs <= tMs) n += 1;
  return n;
}

/** The pause list after pausing at `nowMs` (no-op when already paused). */
export function withPause(
  pauses: readonly PauseInterval[] | undefined,
  nowMs: number,
): PauseInterval[] {
  const list = [...(pauses ?? [])];
  return isOpenPause(list) ? list : [...list, { startMs: nowMs, endMs: null }];
}

/** The pause list after resuming at `nowMs` (no-op when not paused). */
export function withResume(
  pauses: readonly PauseInterval[] | undefined,
  nowMs: number,
): PauseInterval[] {
  const list = [...(pauses ?? [])];
  const last = list.at(-1);
  if (!last || last.endMs !== null) return list;
  return [
    ...list.slice(0, -1),
    { startMs: last.startMs, endMs: Math.max(nowMs, last.startMs) },
  ];
}

/**
 * Orders for sync: a header with more pause progress (a new pause, or a
 * pause that has since been closed) is newer than one with less.
 */
export function pauseProgress(
  pauses: readonly PauseInterval[] | undefined,
): number {
  const list = pauses ?? [];
  return (
    list.length * 2 + (list.length > 0 && list.at(-1)!.endMs !== null ? 1 : 0)
  );
}
