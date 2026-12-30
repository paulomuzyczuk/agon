import {
  activeDurationS,
  activeMsAt,
  isOpenPause,
  normalizePauses,
  pauseProgress,
  pausedMs,
  segmentIndexAt,
  withPause,
  withResume,
} from '@/lib/recordingPauses';
import { FinishRunBodySchema } from '@/lib/liveRecordingRunBody';
import { planReplay } from '@/lib/sampleJournal';

const T0 = 1_800_000_000_000;
const s = (n: number) => T0 + n * 1000;

describe('normalizePauses', () => {
  it('clamps to the recording, closes an open pause at the end, drops empties', () => {
    expect(
      normalizePauses(
        [
          { startMs: s(-5), endMs: s(10) }, // starts before Start
          { startMs: s(50), endMs: s(50) }, // empty
          { startMs: s(90), endMs: null }, // killed while paused
        ],
        s(0),
        s(100),
      ),
    ).toEqual([
      { startMs: s(0), endMs: s(10) },
      { startMs: s(90), endMs: s(100) },
    ]);
  });

  it('merges overlapping pauses and sorts them', () => {
    expect(
      normalizePauses(
        [
          { startMs: s(40), endMs: s(60) },
          { startMs: s(10), endMs: s(45) },
        ],
        s(0),
        s(100),
      ),
    ).toEqual([{ startMs: s(10), endMs: s(60) }]);
  });

  it('ignores a pause that begins after the recording ended', () => {
    expect(
      normalizePauses([{ startMs: s(120), endMs: null }], s(0), s(100)),
    ).toEqual([]);
  });
});

describe('active time', () => {
  const pauses = [
    { startMs: s(100), endMs: s(160) },
    { startMs: s(300), endMs: s(330) },
  ];

  it('excludes paused time from the duration', () => {
    expect(pausedMs(pauses, s(0), s(400))).toBe(90_000);
    expect(activeDurationS(s(0), s(400), pauses)).toBe(310);
  });

  it('is plain wall-clock when never paused', () => {
    expect(activeDurationS(s(0), s(400), [])).toBe(400);
    expect(activeDurationS(s(0), s(400), undefined)).toBe(400);
  });

  it('never goes below 1 s (runs.duration_s is CHECK > 0)', () => {
    expect(activeDurationS(s(0), s(10), [{ startMs: s(0), endMs: null }])).toBe(
      1,
    );
  });

  it('counts an open pause up to now, freezing the live clock', () => {
    const open = [{ startMs: s(100), endMs: null }];
    expect(activeMsAt(s(0), open, s(100))).toBe(100_000);
    expect(activeMsAt(s(0), open, s(500))).toBe(100_000);
  });

  it('maps a time to its active segment', () => {
    const closed = normalizePauses(pauses, s(0), s(400));
    expect(segmentIndexAt(closed, s(50))).toBe(0);
    expect(segmentIndexAt(closed, s(200))).toBe(1);
    expect(segmentIndexAt(closed, s(350))).toBe(2);
  });
});

describe('withPause / withResume', () => {
  it('opens once and closes once', () => {
    const paused = withPause([], s(10));
    expect(isOpenPause(paused)).toBe(true);
    expect(withPause(paused, s(20))).toEqual(paused); // second Pause: no-op
    const resumed = withResume(paused, s(40));
    expect(resumed).toEqual([{ startMs: s(10), endMs: s(40) }]);
    expect(isOpenPause(resumed)).toBe(false);
    expect(withResume(resumed, s(50))).toEqual(resumed); // Resume when running: no-op
  });

  it('orders header states for journal replay', () => {
    const a = withPause([], s(10));
    const b = withResume(a, s(20));
    expect(pauseProgress(undefined)).toBeLessThan(pauseProgress(a));
    expect(pauseProgress(a)).toBeLessThan(pauseProgress(b));
    expect(pauseProgress(b)).toBeLessThan(pauseProgress(withPause(b, s(30))));
  });
});

describe('journal replay keeps pauses (MZY-515)', () => {
  const entry = (record: Record<string, unknown>) => ({
    store: 'recordings' as const,
    record,
  });

  it('a journaled header with a later pause replaces a stale stored one', () => {
    const stored = { status: 'recording', pauses: [] };
    const journaled = {
      status: 'recording',
      pauses: [{ startMs: s(10), endMs: null }],
    };
    expect(planReplay([entry(journaled)], {}, stored).header).toEqual(
      journaled,
    );
  });

  it('does not rewind: an up-to-date stored header wins', () => {
    const stored = {
      status: 'recording',
      pauses: [{ startMs: s(10), endMs: s(20) }],
    };
    const journaled = {
      status: 'recording',
      pauses: [{ startMs: s(10), endMs: null }],
    };
    expect(planReplay([entry(journaled)], {}, stored).header).toBeNull();
  });
});

describe('finish body', () => {
  const base = {
    recordingId: 'r1',
    startedAt: T0,
    endedAt: T0 + 1000,
    deviceName: 'HRM',
    samples: [{ tMs: T0, bpm: 120, sensorContact: 'yes' }],
  };

  it('defaults pauses to [] for an older client', () => {
    expect(FinishRunBodySchema.parse(base).pauses).toEqual([]);
  });

  it('accepts an open pause and rejects a malformed one', () => {
    expect(
      FinishRunBodySchema.safeParse({
        ...base,
        pauses: [{ startMs: T0, endMs: null }],
      }).success,
    ).toBe(true);
    expect(
      FinishRunBodySchema.safeParse({
        ...base,
        pauses: [{ startMs: 'x', endMs: 1 }],
      }).success,
    ).toBe(false);
  });
});
