// Pure helpers for scripts/adb-connect.ts (MZY-665): find the open wireless-debugging
// port of the phone and pick the one adb accepts. No process, no network, so the
// parsing and selection rules are unit-tested with fake output.

export const PORT_MIN = 30000;
export const PORT_MAX = 50000;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** The address must be a plain IPv4 (the phone's tailnet address): it goes into argv, never a shell. */
export function parseHost(value: string | undefined): string {
  const host = (value ?? '').trim();
  const ok = IPV4.test(host) && host.split('.').every((p) => Number(p) <= 255);
  if (!ok)
    throw new Error(
      `adb-connect: expected the phone's IPv4 address, got "${host.slice(0, 40)}"`,
    );
  return host;
}

/** Ports to probe, in order, inclusive. */
export function portRange(min = PORT_MIN, max = PORT_MAX): number[] {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max)
    throw new Error(`adb-connect: bad port range ${min}-${max}`);
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}

export interface AdbDevice {
  serial: string;
  state: string;
}

/** Lines of `adb devices` after the header: "<serial>\t<state>". */
export function parseDevices(output: string): AdbDevice[] {
  return output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('List of devices') && !l.startsWith('*'))
    .map((l) => l.split(/\s+/))
    .filter((p) => p.length >= 2)
    .map(([serial, state]) => ({ serial: serial!, state: state! }));
}

/** `adb connect` prints "connected to" or "already connected to" on success, and exits 0 on failure too. */
export function connectSucceeded(output: string): boolean {
  return (
    /\b(already )?connected to /i.test(output) &&
    !/failed|cannot|unable|refused/i.test(output)
  );
}

const portOf = (serial: string, host: string): number | null => {
  const m = new RegExp(`^${host.replace(/\./g, '\\.')}:(\\d{1,5})$`).exec(
    serial,
  );
  return m ? Number(m[1]) : null;
};

/** Entries for this phone that adb lists but that are not usable (an old port): to disconnect. */
export function staleSerials(
  devices: AdbDevice[],
  host: string,
  keepPort: number | null,
): string[] {
  return devices
    .filter((d) => {
      const port = portOf(d.serial, host);
      return port !== null && port !== keepPort && d.state !== 'device';
    })
    .map((d) => d.serial);
}

/** The first probed port that adb accepted, or null. */
export function pickPort(
  results: { port: number; connected: boolean }[],
): number | null {
  return results.find((r) => r.connected)?.port ?? null;
}
