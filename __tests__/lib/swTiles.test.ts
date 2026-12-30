import { readFileSync } from 'fs';
import { join } from 'path';
import vm from 'vm';

// The service worker's tile cache (MZY-629): a ranged answer is kept under its own key
// and served back as a 206 offline. public/sw.js is plain JS, so it runs here in a
// sandbox with a fake Cache API and a scripted fetch. Fictional bytes.

type Handler = (e: {
  request: Request;
  respondWith: (p: Promise<Response>) => void;
}) => void;

function load(fetchImpl: (r: Request) => Promise<Response>) {
  const store = new Map<string, Response>();
  const cacheFor = () => ({
    match: async (k: Request | string) =>
      store.get(typeof k === 'string' ? k : k.url)?.clone(),
    put: async (k: Request | string, v: Response) =>
      void store.set(typeof k === 'string' ? k : k.url, v),
    delete: async (k: Request | string) =>
      store.delete(typeof k === 'string' ? k : k.url),
    keys: async () => [...store.keys()].map((u) => new Request(u)),
  });
  const handlers: Record<string, Handler> = {};
  const sandbox = {
    self: {
      location: { origin: 'http://tower' },
      addEventListener: (t: string, h: Handler) => (handlers[t] = h),
      clients: { claim() {} },
      skipWaiting() {},
    },
    caches: {
      open: async () => cacheFor(),
      keys: async () => [],
      delete: async () => true,
    },
    fetch: fetchImpl,
    Request,
    Response,
    Headers,
    URL,
    Promise,
    console,
  };
  vm.runInNewContext(
    readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8'),
    sandbox,
  );
  const run = async (headers: Record<string, string>) => {
    let out: Promise<Response> | undefined;
    handlers.fetch?.({
      request: new Request('http://tower/api/map/basemap', { headers }),
      respondWith: (p) => void (out = p),
    });
    return out;
  };
  return { run, store };
}

const partial = (data: string, etag = '"v1"') =>
  new Response(data, {
    status: 206,
    headers: {
      'content-range': `bytes 0-${data.length - 1}/9999`,
      etag,
      'content-type': 'application/octet-stream',
    },
  });

describe('tile ranges in the service worker', () => {
  it('passes a ranged answer through online and keeps it under its range', async () => {
    const sw = load(async () => partial('abcd'));
    const res = await sw.run({ range: 'bytes=0-3' });
    expect(res?.status).toBe(206);
    expect(await res?.text()).toBe('abcd');
    expect(
      [...sw.store.keys()].some((k) => k.includes('range=bytes%3D0-3')),
    ).toBe(true);
  });

  it('serves the kept range as a 206 with its Content-Range when the network is down', async () => {
    let online = true;
    const sw = load(async () => {
      if (!online) throw new TypeError('offline');
      return partial('abcd');
    });
    await sw.run({ range: 'bytes=0-3' });
    online = false;
    const res = await sw.run({ range: 'bytes=0-3' });
    expect(res?.status).toBe(206);
    expect(res?.headers.get('content-range')).toBe('bytes 0-3/9999');
    expect(await res?.text()).toBe('abcd');
  });

  it('fails offline for a range it never saw, so the map falls back', async () => {
    const sw = load(async () => {
      throw new TypeError('offline');
    });
    await expect(sw.run({ range: 'bytes=0-3' })).rejects.toThrow('offline');
  });

  it('empties the cache when a new extract changes the ETag, so files never mix', async () => {
    let etag = '"v1"';
    const sw = load(async () => partial('abcd', etag));
    await sw.run({ range: 'bytes=0-3' });
    await sw.run({ range: 'bytes=4-7' });
    etag = '"v2"';
    await sw.run({ range: 'bytes=8-11' });
    const keys = [...sw.store.keys()];
    expect(keys.some((k) => k.includes('bytes%3D0-3'))).toBe(false);
    expect(keys.some((k) => k.includes('bytes%3D4-7'))).toBe(false);
    expect(keys.some((k) => k.includes('bytes%3D8-11'))).toBe(true);
  });

  it('does not store an error, and leaves a request without a range alone', async () => {
    const sw = load(async () => new Response('nope', { status: 404 }));
    const res = await sw.run({ range: 'bytes=0-3' });
    expect(res?.status).toBe(404);
    expect(sw.store.size).toBe(0);
    const plain = await sw.run({});
    expect(plain?.status).toBe(404);
    expect(sw.store.size).toBe(0);
  });
});
