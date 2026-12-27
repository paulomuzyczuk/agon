// The dot on the bottom menu: something is waiting to sync (accent) or the
// server rejected something (clay red). Failed wins. Null = nothing queued.

export type SyncDot = 'pending' | 'failed' | null;

export function syncDot(groups: { status: 'pending' | 'failed' }[]): SyncDot {
  if (groups.some((g) => g.status === 'failed')) return 'failed';
  return groups.length > 0 ? 'pending' : null;
}
