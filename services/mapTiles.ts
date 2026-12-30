import { createReadStream } from 'fs';
import { open, stat } from 'fs/promises';
import { join } from 'path';
import { Readable } from 'stream';
import { bytesToHeader } from 'pmtiles';
import { parseByteRange } from '../lib/byteRange';
import type { Bounds } from '../lib/mapGeometry';

// Serves the self-hosted basemap (MZY-629): one PMTiles file on disk, read by the
// browser with HTTP range requests. The path is fixed, never built from a request,
// so there is nothing to traverse; the file is replaced by re-running the extract
// (docs/self-hosting/maps.md), not by code. Both routes sit behind the login gate
// like every other /api path: they are not in the public-path allowlist.

export const TILES_FILE = 'data/tiles/basemap.pmtiles';

export const tilesPath = (): string => join(process.cwd(), TILES_FILE);

const HEADER_BYTES = 127;

const json = (
  body: unknown,
  status: number,
  headers: HeadersInit = {},
): Response =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });

export interface MapExtent {
  /** False when no tile file is installed: the pages keep the flat route line. */
  available: boolean;
  bounds?: Bounds;
  minZoom?: number;
  maxZoom?: number;
}

/** What the installed extract covers, read from the file's own header. */
export async function readExtent(
  path: string = tilesPath(),
): Promise<MapExtent> {
  let handle;
  try {
    handle = await open(path, 'r');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      return { available: false };
    throw err;
  }
  try {
    const buf = Buffer.alloc(HEADER_BYTES);
    const { bytesRead } = await handle.read(buf, 0, HEADER_BYTES, 0);
    if (bytesRead < HEADER_BYTES) return { available: false };
    const view = buf.buffer.slice(
      buf.byteOffset,
      buf.byteOffset + HEADER_BYTES,
    );
    const h = bytesToHeader(view);
    if (h.tileType !== 1) return { available: false }; // 1 = MVT, the only type the style reads
    return {
      available: true,
      bounds: {
        west: h.minLon,
        south: h.minLat,
        east: h.maxLon,
        north: h.maxLat,
      },
      minZoom: h.minZoom,
      maxZoom: h.maxZoom,
    };
  } finally {
    await handle.close();
  }
}

/**
 * The archive, whole or by byte range. 206 for a range, 200 for none, 416 for one
 * we cannot honour, 404 when no file is installed. The body is a stream: a 117 MB
 * file is never in memory, and a closed connection destroys the read.
 */
export async function serveTiles(
  request: Request,
  path: string = tilesPath(),
): Promise<Response> {
  let info;
  try {
    info = await stat(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      return json({ error: 'no map tiles installed' }, 404);
    throw err;
  }
  const size = info.size;
  const etag = `"${size}-${Math.floor(info.mtimeMs)}"`;
  const base = {
    'Accept-Ranges': 'bytes',
    ETag: etag,
    // The browser may reuse byte ranges for a day; a new extract changes the ETag.
    'Cache-Control': 'private, max-age=86400',
    'Content-Type': 'application/octet-stream',
  };
  const range = parseByteRange(request.headers.get('range'), size);
  if (range === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: { ...base, 'Content-Range': `bytes */${size}` },
    });
  }
  if (range === null && request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: base });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const stream = createReadStream(path, { start, end });
  request.signal.addEventListener('abort', () => stream.destroy(), {
    once: true,
  });
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status: range ? 206 : 200,
    headers: {
      ...base,
      'Content-Length': String(end - start + 1),
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}
