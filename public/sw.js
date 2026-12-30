/* Agon service worker (MZY-207) — the offline shell.
 *
 * Hand-rolled (no Workbox/Serwist): a few dozen lines of fetch strategies,
 * in the same spirit as the hand-rolled outbox + pull (MZY-28 decision 4).
 * It never touches athlete data semantics — the device replica lives in
 * IndexedDB (lib/sync/replica.ts); this only keeps pages and reads openable
 * without a network.
 *
 *   navigations      network-first, cached copy offline (/nutrition, /health, /lift
 *                    and /record are precached with their JS/CSS on install)
 *   /_next/static/*  cache-first — content-hashed, immutable
 *   GET /api/*       network-first, cached copy offline: the read-through
 *                    for ingested data (runs, streams, marts) and reference
 *                    data (goals, foods). Never: /api/sync/* and /api/auth/*.
 *   RSC fetches      network-first (client-side navigation payloads)
 *   map fonts        /map-fonts/* cache-first: static glyph files, same as /_next/static
 *   map tiles        /api/map/basemap is read with byte ranges; each answer is kept
 *                    under its own range key (MZY-629) and served from there offline
 *
 * Only 200, non-redirected responses are cached, so a login redirect after
 * a session expires is never stored as a page. Bump VERSION to drop caches.
 */
const VERSION = 'agon-v1';
const PAGES = `${VERSION}-pages`;
const STATIC = `${VERSION}-static`;
const API = `${VERSION}-api`;
const TILES = `${VERSION}-tiles`;
const TILE_PATH = '/api/map/basemap';
// A Berlin-sized extract is some 117 MB; the ranges one actually views are a few MB.
const TILE_MAX_ENTRIES = 6000;
const TILE_META = '/__tiles-etag';
const SHELL = [
  '/',
  '/nutrition',
  '/health',
  '/record',
  '/lift',
  '/lift/A',
  '/lift/B',
  '/lift/C',
  '/lift/session',
  '/lift/summary',
  '/lift/physio',
];

function cacheable(res) {
  return (
    res &&
    res.ok &&
    res.status === 200 &&
    !res.redirected &&
    res.type === 'basic'
  );
}

async function precacheShell() {
  const pages = await caches.open(PAGES);
  const statics = await caches.open(STATIC);
  for (const path of SHELL) {
    try {
      const res = await fetch(path, { credentials: 'same-origin' });
      if (!cacheable(res)) continue; // signed out: nothing to cache yet
      await pages.put(path, res.clone());
      const html = await res.text();
      const assets = [
        ...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g),
      ].map((m) => m[1]);
      await Promise.all(
        [...new Set(assets)].map((a) =>
          statics
            .match(a)
            .then((hit) => hit || statics.add(a).catch(() => undefined)),
        ),
      );
    } catch {
      // Offline during install: the runtime strategies fill the caches later.
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

// The page asks for this after every successful sync — i.e. when it is
// certainly signed in. Install-time precaching alone is not enough: the SW
// is often installed from /login, where every shell page still redirects.
self.addEventListener('message', (event) => {
  if (event.data === 'precache') event.waitUntil(precacheShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !k.startsWith(VERSION))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName, key) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (cacheable(res)) await cache.put(key || request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key || request);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (cacheable(res)) await cache.put(request, res.clone());
  return res;
}

// The Cache API refuses a 206, so each ranged answer is stored as a 200 under a key
// made of the path and the range, with its Content-Range kept, and served back as
// the 206 it was. Network-first (online, the browser's own HTTP cache already
// serves repeats): the cache is what an offline visit reads. A new extract changes
// the file's ETag; the first answer carrying a different one empties the tile cache,
// so offline never mixes the header of one file with the tiles of another.
function tileKey(request, range) {
  return new Request(
    `${new URL(request.url).origin}${TILE_PATH}?range=${encodeURIComponent(range)}`,
  );
}

function asPartial(hit) {
  const headers = new Headers(hit.headers);
  return new Response(hit.body, { status: 206, headers });
}

async function trimTiles(cache) {
  const keys = (await cache.keys()).filter((k) => !k.url.endsWith(TILE_META));
  for (const k of keys.slice(0, Math.max(0, keys.length - TILE_MAX_ENTRIES))) {
    await cache.delete(k);
  }
}

async function rememberTile(cache, key, res) {
  const etag = res.headers.get('etag') || '';
  const metaKey = new Request(self.location.origin + TILE_META);
  const known = await cache.match(metaKey);
  if (known && (await known.text()) !== etag) {
    for (const k of await cache.keys()) await cache.delete(k);
  }
  await cache.put(metaKey, new Response(etag));
  const headers = new Headers();
  for (const h of ['content-range', 'content-type', 'etag']) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  await cache.put(
    key,
    new Response(await res.clone().arrayBuffer(), { status: 200, headers }),
  );
  await trimTiles(cache);
}

async function tileRange(request) {
  const range = request.headers.get('range');
  if (!range) return fetch(request);
  const cache = await caches.open(TILES);
  const key = tileKey(request, range);
  try {
    const res = await fetch(request);
    if (res.status === 206 && !res.redirected) {
      await rememberTile(cache, key, res).catch(() => undefined);
    }
    return res;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return asPartial(hit);
    throw err;
  }
}

function offlinePage() {
  return new Response(
    '<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#0a0a0a;color:#e7e9ec;font-family:system-ui;padding:2rem">' +
      '<h1>Offline</h1><p>This page hasn’t been opened on this device yet. Nutrition, health and record work offline once visited.</p></body>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (
    path.startsWith('/api/sync/') ||
    path.startsWith('/api/auth/') ||
    path === '/sw.js'
  )
    return;

  if (request.mode === 'navigate') {
    // Keyed by path: one cached copy per page, whatever the query string.
    event.respondWith(
      networkFirst(request, PAGES, path).catch(() => offlinePage()),
    );
  } else if (
    path.startsWith('/_next/static/') ||
    path.startsWith('/map-fonts/')
  ) {
    event.respondWith(cacheFirst(request));
  } else if (path === TILE_PATH) {
    event.respondWith(tileRange(request));
  } else if (path.startsWith('/api/')) {
    event.respondWith(networkFirst(request, API));
  } else if (request.headers.get('RSC') === '1') {
    event.respondWith(networkFirst(request, PAGES));
  }
});
