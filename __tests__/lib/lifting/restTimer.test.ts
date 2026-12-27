import {
  adjust,
  blinkVisible,
  overrunMs,
  remainingMs,
  restView,
  signedRemainingMs,
  startRest,
} from '@/lib/lifting/restTimer';

const T0 = 1_800_000_000_000;

describe('rest timer', () => {
  it('counts down from the prescription and never goes below zero', () => {
    const r = startRest(T0, 90);
    expect(remainingMs(r, T0)).toBe(90_000);
    expect(remainingMs(r, T0 + 30_000)).toBe(60_000);
    expect(remainingMs(r, T0 + 120_000)).toBe(0);
    expect(overrunMs(r, T0 + 120_000)).toBe(30_000);
    expect(overrunMs(r, T0 + 10_000)).toBe(0);
  });

  it('is right after any gap: time derives from endsAt, not from ticks', () => {
    // Property-style: whatever sequence of (possibly huge) gaps the page sees —
    // a phone asleep for minutes, a frozen WebView — the reading depends only on `now`.
    let seed = 42;
    const rand = () =>
      (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
    for (let run = 0; run < 200; run++) {
      const rest = startRest(T0, Math.floor(rand() * 300));
      let now = T0;
      for (let tick = 0; tick < 20; tick++) {
        now += Math.floor(rand() * 400_000); // up to ~6.7 min between ticks
        expect(signedRemainingMs(rest, now)).toBe(rest.endsAt - now);
        expect(remainingMs(rest, now)).toBe(Math.max(0, rest.endsAt - now));
        expect(overrunMs(rest, now)).toBe(Math.max(0, now - rest.endsAt));
        // Same answer whether or not we looked in between.
        expect(restView(rest, now)).toEqual(restView({ ...rest }, now));
      }
    }
  });

  it('shows the time after the phone slept for 5 minutes', () => {
    const r = startRest(T0, 180);
    expect(restView(r, T0 + 300_000)).toEqual({
      phase: 'overrun',
      text: '+2:00',
      visible: true,
    });
    expect(restView(r, T0 + 130_000).text).toBe('0:50');
  });

  it('adjusts by ±15 s, never before the start', () => {
    const r = startRest(T0, 20);
    expect(adjust(r, 15_000).endsAt).toBe(T0 + 35_000);
    expect(adjust(r, -15_000).endsAt).toBe(T0 + 5_000);
    expect(adjust(adjust(r, -15_000), -15_000).endsAt).toBe(T0);
  });

  it('blinks exactly three times at zero, then stays solid', () => {
    const samples = Array.from({ length: 6 }, (_, i) =>
      blinkVisible(i * 400 + 200),
    );
    expect(samples).toEqual([false, true, false, true, false, true]);
    const hidden = samples.filter((v) => !v).length;
    expect(hidden).toBe(3);
    expect(blinkVisible(2_400)).toBe(true);
    expect(blinkVisible(60_000)).toBe(true);
    expect(blinkVisible(-1)).toBe(true);
  });

  it('walks counting -> blinking -> overrun count-up', () => {
    const r = startRest(T0, 3);
    expect(restView(r, T0)).toEqual({
      phase: 'counting',
      text: '0:03',
      visible: true,
    });
    expect(restView(r, T0 + 2_100).text).toBe('0:01'); // last second reads 0:01
    expect(restView(r, T0 + 3_000)).toEqual({
      phase: 'blinking',
      text: '0:00',
      visible: false,
    });
    expect(restView(r, T0 + 3_500)).toEqual({
      phase: 'blinking',
      text: '0:00',
      visible: true,
    });
    expect(restView(r, T0 + 3_000 + 2_400)).toEqual({
      phase: 'overrun',
      text: '+0:02',
      visible: true,
    });
    expect(restView(r, T0 + 3_000 + 12_000).text).toBe('+0:12');
  });

  it('never shows more than the prescription when the clock tick predates the rest', () => {
    const r = startRest(T0, 150);
    expect(restView(r, T0 - 250).text).toBe('2:30');
  });
});
