import {
  connectSucceeded,
  parseDevices,
  parseHost,
  pickPort,
  portRange,
  staleSerials,
} from '@/lib/adbConnect';

// Fictional documentation addresses (RFC 5737), fake adb output.
const HOST = '192.0.2.7';

describe('parseHost', () => {
  it('accepts an IPv4 and refuses anything that could reach a shell or is not an address', () => {
    expect(parseHost(' 192.0.2.7 ')).toBe(HOST);
    for (const bad of [
      '',
      undefined,
      'phone.local',
      '1.2.3',
      '1.2.3.999',
      '1.2.3.4; rm -rf /',
      '$(id)',
    ])
      expect(() => parseHost(bad)).toThrow(/adb-connect/);
  });
});

describe('portRange', () => {
  it('is inclusive and ordered, and refuses a bad range', () => {
    expect(portRange(30000, 30002)).toEqual([30000, 30001, 30002]);
    expect(portRange()).toHaveLength(20001);
    expect(() => portRange(5, 1)).toThrow();
  });
});

describe('parseDevices', () => {
  it('reads serial and state, skipping the header and daemon lines', () => {
    const out = `* daemon started successfully\nList of devices attached\n${HOST}:41111\toffline\nR5CT1234567\tdevice\n\n`;
    expect(parseDevices(out)).toEqual([
      { serial: `${HOST}:41111`, state: 'offline' },
      { serial: 'R5CT1234567', state: 'device' },
    ]);
    expect(parseDevices('List of devices attached\n\n')).toEqual([]);
  });
});

describe('connectSucceeded', () => {
  it('is true for connected and already connected, false for every failure form', () => {
    expect(connectSucceeded(`connected to ${HOST}:40001`)).toBe(true);
    expect(connectSucceeded(`already connected to ${HOST}:40001`)).toBe(true);
    expect(connectSucceeded(`failed to connect to '${HOST}:40001'`)).toBe(
      false,
    );
    expect(
      connectSucceeded(`cannot connect to ${HOST}:40001: Connection refused`),
    ).toBe(false);
    expect(connectSucceeded('')).toBe(false);
  });
});

describe('staleSerials', () => {
  const devices = [
    { serial: `${HOST}:41111`, state: 'offline' },
    { serial: `${HOST}:42222`, state: 'device' },
    { serial: `${HOST}:43333`, state: 'unauthorized' },
    { serial: '192.0.2.70:44444', state: 'offline' },
    { serial: 'R5CT1234567', state: 'device' },
  ];
  it("lists only this phone's unusable entries on another port", () => {
    expect(staleSerials(devices, HOST, 42222)).toEqual([
      `${HOST}:41111`,
      `${HOST}:43333`,
    ]);
  });
  it('never lists the kept port, a live entry, another host or a USB serial', () => {
    expect(staleSerials(devices, HOST, 41111)).not.toContain(`${HOST}:41111`);
    expect(staleSerials(devices, HOST, null)).not.toContain(`${HOST}:42222`);
    expect(staleSerials(devices, HOST, null)).not.toContain('192.0.2.70:44444');
  });
});

describe('pickPort', () => {
  it('takes the first port adb accepted, or null', () => {
    expect(
      pickPort([
        { port: 1, connected: false },
        { port: 2, connected: true },
        { port: 3, connected: true },
      ]),
    ).toBe(2);
    expect(pickPort([{ port: 1, connected: false }])).toBeNull();
    expect(pickPort([])).toBeNull();
  });
});
