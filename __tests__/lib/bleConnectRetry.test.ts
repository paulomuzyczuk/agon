import { connectWithRetry, isRetryable } from '@/lib/ble/connectRetry';
import { BleCancelledError, BlePermissionError } from '@/lib/ble/transport';
import { createFakeBleTransport } from '../record/fakeBleTransport';

const DEV = { id: 'd1', name: 'SPD' };
const opts = (sleeps: number[] = []) => ({
  sleep: async (ms: number) => void sleeps.push(ms),
});

describe('connectWithRetry', () => {
  it('connects first time without waiting', async () => {
    const t = createFakeBleTransport();
    const sleeps: number[] = [];
    await connectWithRetry(t, DEV, () => {}, opts(sleeps));
    expect(t.connectCalls('d1')).toBe(1);
    expect(sleeps).toEqual([]);
  });

  it('waits 1.5 s then 3 s between tries, closing the link each time', async () => {
    const t = createFakeBleTransport();
    t.failConnectTimes('d1', 'Connection timeout.', 2);
    const sleeps: number[] = [];
    const tries: Array<[number, number]> = [];
    await connectWithRetry(t, DEV, () => {}, {
      ...opts(sleeps),
      onAttempt: (a, of) => tries.push([a, of]),
    });
    expect(sleeps).toEqual([1500, 3000]);
    expect(tries).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(t.connected('d1')).toBe(true);
  });

  it('reports the failure with the number of tries', async () => {
    const t = createFakeBleTransport();
    t.failConnect('d1', 'Connection timeout.');
    await expect(
      connectWithRetry(t, DEV, () => {}, { ...opts(), attempts: 2 }),
    ).rejects.toThrow('Connection timeout. (after 2 tries)');
    expect(t.connectCalls('d1')).toBe(2);
  });

  it('does not retry a denied permission or a dismissed picker', async () => {
    expect(isRetryable(new BlePermissionError())).toBe(false);
    expect(isRetryable(new BleCancelledError())).toBe(false);
    expect(isRetryable(new Error('Connection timeout.'))).toBe(true);
    const denied = new BlePermissionError();
    const t = createFakeBleTransport();
    t.connect = async () => {
      throw denied;
    };
    await expect(connectWithRetry(t, DEV, () => {}, opts())).rejects.toBe(
      denied,
    );
  });
});
