import {
  holdAwakeForRecording,
  releaseRecordingWakeLock,
} from '../recordingPower';

// Keep the screen on during a workout (decision 1, MZY-524). In a browser:
// the Screen Wake Lock API, re-acquired when the page becomes visible again
// (the browser drops the lock whenever the tab is hidden). In the Android
// shell: also the native wake lock that app/record uses, since WebView timers
// freeze about a minute after screen-off (.claude/rules/live-recording.md).

interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', cb: () => void): void;
}
type WakeLockApi = { request(type: 'screen'): Promise<Sentinel> };

/** Hold the screen awake; `onChange(held)` reports when the browser lock is gained or lost. Returns the release function. */
export function holdScreenAwake(onChange: (held: boolean) => void): () => void {
  const api = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
  let sentinel: Sentinel | null = null;
  let stopped = false;

  const acquire = async () => {
    if (!api || stopped || document.visibilityState !== 'visible') return;
    try {
      const s = await api.request('screen');
      if (stopped) return void s.release().catch(() => {});
      sentinel = s;
      onChange(true);
      s.addEventListener('release', () => onChange(false));
    } catch {
      onChange(false); // denied (battery saver, no permission): the chip says so
    }
  };
  const onVisible = () => void acquire();

  holdAwakeForRecording();
  void acquire();
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVisible);
    void sentinel?.release().catch(() => {});
    releaseRecordingWakeLock();
    onChange(false);
  };
}
