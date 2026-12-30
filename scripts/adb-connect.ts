import { spawn } from 'node:child_process';
import {
  connectSucceeded,
  parseDevices,
  parseHost,
  pickPort,
  portRange,
  staleSerials,
} from '../lib/adbConnect';

// Find the phone's open wireless-debugging port and run `adb connect` (MZY-665), so
// AGON_ADB_DEVICE does not go stale when the port changes.
//
//   pnpm adb:connect [host]        host defaults to $AGON_ADB_HOST, else the phone's tailnet address
//
// Scans 30000-50000 with `nc -z -w1` (bounded parallelism, bounded total time), then
// `adb connect` on each hit with a timeout, and `adb disconnect` on this phone's dead
// entries. It only opens the adb connection; it never touches the lock screen or the
// phone's settings. Every command is spawned with an argument array, never a shell.

const DEFAULT_HOST = '100.100.64.86';
const CONCURRENCY = 200;
const SCAN_BUDGET_MS = 90_000;
const CONNECT_TIMEOUT_MS = 8_000;

function run(
  cmd: string,
  args: string[],
  timeoutMs: number,
): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', (e) => resolve({ code: null, out: String(e.message) }));
    child.on('close', (code) => resolve({ code, out }));
  });
}

async function scan(host: string): Promise<number[]> {
  const queue = portRange();
  const hits: number[] = [];
  const deadline = Date.now() + SCAN_BUDGET_MS;
  const worker = async () => {
    for (let port = queue.shift(); port !== undefined; port = queue.shift()) {
      if (Date.now() > deadline) return;
      const { code } = await run('nc', ['-z', '-w1', host, String(port)], 3000);
      if (code === 0) hits.push(port);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (queue.length > 0) console.error('adb-connect: scan budget used up');
  return hits.sort((a, b) => a - b);
}

async function main(): Promise<void> {
  const host = parseHost(
    process.argv[2] ?? process.env.AGON_ADB_HOST ?? DEFAULT_HOST,
  );
  const open = await scan(host);
  console.error(`adb-connect: ${open.length} open port(s) on ${host}`);
  const results: { port: number; connected: boolean }[] = [];
  for (const port of open) {
    const { out } = await run(
      'adb',
      ['connect', `${host}:${port}`],
      CONNECT_TIMEOUT_MS,
    );
    const connected = connectSucceeded(out);
    results.push({ port, connected });
    if (connected) break;
  }
  const port = pickPort(results);
  const devices = parseDevices((await run('adb', ['devices'], 5000)).out);
  for (const serial of staleSerials(devices, host, port))
    await run('adb', ['disconnect', serial], CONNECT_TIMEOUT_MS);
  if (port === null) {
    console.error(
      'adb-connect: no port accepted adb; is wireless debugging on, and the phone awake?',
    );
    process.exit(1);
  }
  console.log(`export AGON_ADB_DEVICE=${host}:${port}`);
}

void main();
