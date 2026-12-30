import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { readExtent, serveTiles } from '@/services/mapTiles';
import { isPublicPath } from '@/lib/auth/cookie';

// The self-hosted tile route (MZY-629): range support, the missing-file and bad-range
// paths, the extent read from the file header, and the login gate. Fictional bytes.

const dir = mkdtempSync(join(tmpdir(), 'agon-tiles-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A 127-byte PMTiles v3 header with the given bounds and zooms, followed by 1000 filler bytes. */
function archive(
  opts: { tileType?: number; bounds?: [number, number, number, number] } = {},
): Buffer {
  const head = Buffer.alloc(127);
  head.write('PMTiles', 0, 'latin1');
  head.writeUInt8(3, 7);
  head.writeUInt8(opts.tileType ?? 1, 99);
  head.writeUInt8(0, 100); // min zoom
  head.writeUInt8(15, 101); // max zoom
  const [w, s, e, n] = opts.bounds ?? [12.9, 52.2, 13.95, 52.8];
  head.writeInt32LE(Math.round(w * 1e7), 102);
  head.writeInt32LE(Math.round(s * 1e7), 106);
  head.writeInt32LE(Math.round(e * 1e7), 110);
  head.writeInt32LE(Math.round(n * 1e7), 114);
  const body = Buffer.alloc(1000);
  for (let i = 0; i < body.length; i++) body[i] = i % 251;
  return Buffer.concat([head, body]);
}

const file = join(dir, 'basemap.pmtiles');
const bytes = archive();
writeFileSync(file, bytes);
const req = (headers: Record<string, string> = {}) =>
  new Request('http://x/api/map/basemap', { headers });
const body = async (r: Response) => Buffer.from(await r.arrayBuffer());

describe('serveTiles', () => {
  it('answers a range with 206, the exact bytes and a Content-Range', async () => {
    const res = await serveTiles(req({ range: 'bytes=127-226' }), file);
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(
      `bytes 127-226/${bytes.length}`,
    );
    expect(res.headers.get('content-length')).toBe('100');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect((await body(res)).equals(bytes.subarray(127, 227))).toBe(true);
  });

  it('serves the last bytes for a suffix range and the tail for an open range', async () => {
    const suffix = await serveTiles(req({ range: 'bytes=-10' }), file);
    expect((await body(suffix)).equals(bytes.subarray(bytes.length - 10))).toBe(
      true,
    );
    const open = await serveTiles(
      req({ range: `bytes=${bytes.length - 5}-` }),
      file,
    );
    expect((await body(open)).equals(bytes.subarray(bytes.length - 5))).toBe(
      true,
    );
  });

  it('serves the whole file with 200 when there is no Range header, and 304 for a matching ETag', async () => {
    const full = await serveTiles(req(), file);
    expect(full.status).toBe(200);
    expect((await body(full)).equals(bytes)).toBe(true);
    const etag = full.headers.get('etag') as string;
    expect(etag).toMatch(/^"\d+-\d+"$/);
    const again = await serveTiles(req({ 'if-none-match': etag }), file);
    expect(again.status).toBe(304);
  });

  it('answers 416 with the size for a range past the end or a malformed one', async () => {
    for (const range of [
      `bytes=${bytes.length}-`,
      'bytes=5-1',
      'bytes=0-1,4-5',
      'garbage',
    ]) {
      const res = await serveTiles(req({ range }), file);
      expect(res.status).toBe(416);
      expect(res.headers.get('content-range')).toBe(`bytes */${bytes.length}`);
    }
  });

  it('answers 404 with a plain message, not a path, when no file is installed', async () => {
    const res = await serveTiles(req(), join(dir, 'missing.pmtiles'));
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).toContain('no map tiles installed');
    expect(text).not.toContain(dir);
  });

  it('cannot be steered by the request: the file is fixed, a path in the query changes nothing', async () => {
    const res = await serveTiles(
      new Request('http://x/api/map/basemap?file=../../etc/passwd'),
      file,
    );
    expect((await body(res)).equals(bytes)).toBe(true);
  });
});

describe('readExtent', () => {
  it('reads the covered box and zooms from the header, so a bigger extract needs no code change', async () => {
    expect(await readExtent(file)).toEqual({
      available: true,
      bounds: { west: 12.9, south: 52.2, east: 13.95, north: 52.8 },
      minZoom: 0,
      maxZoom: 15,
    });
    const other = join(dir, 'paris.pmtiles');
    writeFileSync(other, archive({ bounds: [2.0, 48.5, 2.7, 49.0] }));
    expect((await readExtent(other)).bounds).toEqual({
      west: 2.0,
      south: 48.5,
      east: 2.7,
      north: 49.0,
    });
  });

  it('is unavailable when there is no file, a truncated file, or tiles of another type', async () => {
    expect(await readExtent(join(dir, 'missing.pmtiles'))).toEqual({
      available: false,
    });
    const short = join(dir, 'short.pmtiles');
    writeFileSync(short, Buffer.alloc(40));
    expect(await readExtent(short)).toEqual({ available: false });
    const png = join(dir, 'png.pmtiles');
    writeFileSync(png, archive({ tileType: 2 }));
    expect(await readExtent(png)).toEqual({ available: false });
  });
});

describe('the login gate', () => {
  it('keeps both map routes behind the session: neither is public', () => {
    expect(isPublicPath('/api/map/basemap')).toBe(false);
    expect(isPublicPath('/api/map/extent')).toBe(false);
    expect(isPublicPath('/api/map/basemap.pmtiles')).toBe(false);
    expect(isPublicPath('/data/tiles/basemap.pmtiles')).toBe(false);
  });
});
