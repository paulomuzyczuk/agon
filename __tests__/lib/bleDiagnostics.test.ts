import { BLE_LOG_KEY, createBleLog, formatBleLog } from '@/lib/ble/diagnostics';

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(BLE_LOG_KEY, initial);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('createBleLog', () => {
  it('stamps entries, persists them and reloads them', () => {
    const storage = memoryStorage();
    const log = createBleLog(storage, () => 1_000);
    log.add({
      sensor: 'SPD',
      step: 'connect',
      ok: false,
      attempt: 1,
      detail: 'x',
    });
    expect(log.list()).toEqual([
      {
        at: 1_000,
        sensor: 'SPD',
        step: 'connect',
        ok: false,
        attempt: 1,
        detail: 'x',
      },
    ]);
    expect(createBleLog(storage).list()).toHaveLength(1); // a new session sees it
  });

  it('keeps only the newest entries', () => {
    const log = createBleLog(memoryStorage(), () => 0, 3);
    for (let i = 0; i < 5; i++) {
      log.add({ sensor: 's', step: 'pick', ok: true, detail: String(i) });
    }
    expect(log.list().map((e) => e.detail)).toEqual(['2', '3', '4']);
  });

  it('survives corrupt or unavailable storage', () => {
    expect(createBleLog(memoryStorage('{not json')).list()).toEqual([]);
    expect(createBleLog(memoryStorage('[1,{"at":1}]')).list()).toEqual([]);
    const throwing = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {},
    };
    const log = createBleLog(throwing, () => 5);
    log.add({ sensor: 's', step: 'pick', ok: true });
    expect(log.list()).toHaveLength(1); // still kept in memory
    expect(createBleLog(null).list()).toEqual([]);
  });

  it('clears, and tells subscribers about every change', () => {
    const storage = memoryStorage();
    const log = createBleLog(storage);
    const seen: number[] = [];
    const off = log.subscribe(() => seen.push(log.list().length));
    log.add({ sensor: 's', step: 'pick', ok: true });
    log.clear();
    off();
    log.add({ sensor: 's', step: 'pick', ok: true });
    expect(seen).toEqual([1, 0]);
    expect(storage.getItem(BLE_LOG_KEY)).not.toBeNull();
  });
});

describe('formatBleLog', () => {
  it('prints one readable line per entry', () => {
    const at = Date.parse('2026-12-26T23:10:05Z');
    expect(
      formatBleLog(
        [
          {
            at,
            sensor: 'SPD-1',
            step: 'connect',
            ok: false,
            attempt: 2,
            ms: 5000,
            detail: 'Connection timeout.',
          },
          { at, sensor: 'SPD-1', step: 'connected', ok: true },
        ],
        'UTC',
      ),
    ).toBe(
      '23:10:05 · SPD-1 · connect #2 · FAILED · 5000 ms · Connection timeout.\n' +
        '23:10:05 · SPD-1 · connected · ok',
    );
  });
});
