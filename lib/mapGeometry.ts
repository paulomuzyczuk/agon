// Pure geometry for the route map (MZY-629): which points are usable, the box
// around them, whether a track sits inside the installed map extract, and the
// camera that fits it. No DOM, no MapLibre: unit-tested directly, and the map
// component only applies what this returns. Positions are [lng, lat] (GeoJSON order).

export type LngLat = [number, number];

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Web Mercator stops being defined at the poles; MapLibre clamps here. */
const MAX_LAT = 85.0511;
/** MapLibre's world is 512 px wide at zoom 0 (its tile size), unlike the 256 px of older raster maps. */
const TILE_SIZE = 512;
/** Never let a route a few metres wide zoom to the tile pixels: 16 is the deepest useful street zoom. */
export const MAX_FIT_ZOOM = 16;

/**
 * The usable positions of a track: both coordinates present, finite and on the
 * globe. The recorder stores null for a missing fix; (0, 0) is a receiver's
 * "no fix yet" and is dropped too, nobody runs in the Gulf of Guinea.
 */
export function validPoints(
  lat: (number | null)[],
  lng: (number | null)[],
): LngLat[] {
  const out: LngLat[] = [];
  const n = Math.min(lat.length, lng.length);
  for (let i = 0; i < n; i++) {
    const la = lat[i];
    const lo = lng[i];
    if (la == null || lo == null) continue;
    if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
    if (Math.abs(la) > 90 || Math.abs(lo) > 180) continue;
    if (la === 0 && lo === 0) continue;
    out.push([lo, la]);
  }
  return out;
}

export function boundsOf(points: LngLat[]): Bounds | null {
  const first = points[0];
  if (!first) return null;
  const b: Bounds = {
    west: first[0],
    east: first[0],
    south: first[1],
    north: first[1],
  };
  for (const [lo, la] of points) {
    if (lo < b.west) b.west = lo;
    if (lo > b.east) b.east = lo;
    if (la < b.south) b.south = la;
    if (la > b.north) b.north = la;
  }
  return b;
}

/**
 * Grow a box by `fraction` of its own span on every side, but by at least
 * `minDeg` degrees: a track that is a single point (or a straight north-south
 * line) has no span to take a fraction of.
 */
export function padBounds(
  b: Bounds,
  fraction: number,
  minDeg = 0.0005,
): Bounds {
  const padX = Math.max((b.east - b.west) * fraction, minDeg);
  const padY = Math.max((b.north - b.south) * fraction, minDeg);
  return {
    west: Math.max(b.west - padX, -180),
    east: Math.min(b.east + padX, 180),
    south: Math.max(b.south - padY, -MAX_LAT),
    north: Math.min(b.north + padY, MAX_LAT),
  };
}

/**
 * The decision between the real map and the flat line: the track's whole box
 * must lie inside the extract. A track that leaves it would show a map with a
 * blank hole under part of the route, which is worse than no map. The extract
 * comes from the file's own header, so a bigger extract changes this answer
 * with no code change.
 */
export function boundsInside(inner: Bounds, outer: Bounds): boolean {
  return (
    inner.west >= outer.west &&
    inner.east <= outer.east &&
    inner.south >= outer.south &&
    inner.north <= outer.north
  );
}

/** Mercator y in [0, 1], 0 at the north edge of the world. */
function mercatorY(lat: number): number {
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2;
}

function latFromMercatorY(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

export interface Camera {
  center: LngLat;
  zoom: number;
}

export interface FitOptions {
  /** Pixels kept free on every side. */
  paddingPx?: number;
  minZoom?: number;
  maxZoom?: number;
}

/**
 * The centre and zoom that put `b` inside a `width` x `height` pixel viewport
 * with `paddingPx` to spare. The same maths as MapLibre's own fitBounds, kept
 * here so it is tested, and so "fit to route" (on open and on the button) is
 * one function.
 */
export function fitCamera(
  b: Bounds,
  viewport: { width: number; height: number },
  opts: FitOptions = {},
): Camera {
  const pad = opts.paddingPx ?? 24;
  const availW = Math.max(viewport.width - 2 * pad, 1);
  const availH = Math.max(viewport.height - 2 * pad, 1);
  const lngFrac = Math.max((b.east - b.west) / 360, 1e-9);
  const yNorth = mercatorY(b.north);
  const ySouth = mercatorY(b.south);
  const yFrac = Math.max(Math.abs(ySouth - yNorth), 1e-9);
  const zoomX = Math.log2(availW / (TILE_SIZE * lngFrac));
  const zoomY = Math.log2(availH / (TILE_SIZE * yFrac));
  const zoom = Math.max(
    opts.minZoom ?? 0,
    Math.min(zoomX, zoomY, opts.maxZoom ?? MAX_FIT_ZOOM),
  );
  return {
    center: [(b.west + b.east) / 2, latFromMercatorY((yNorth + ySouth) / 2)],
    zoom,
  };
}

/**
 * At most `max` points, always keeping the first and the last, evenly spread.
 * A 3-hour ride at 1 Hz is 10 800 fixes; the map needs a few hundred.
 */
export function thin(points: LngLat[], max: number): LngLat[] {
  if (max < 2) throw new Error(`thin: max must be at least 2, received ${max}`);
  if (points.length <= max) return points;
  const out: LngLat[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i++)
    out.push(points[Math.round(i * step)] as LngLat);
  return out;
}

/** At most this many vertices go to the map. */
export const MAX_ROUTE_VERTICES = 1500;

export interface RouteFeatures {
  type: 'FeatureCollection';
  features: (
    | {
        type: 'Feature';
        properties: Record<string, never>;
        geometry: { type: 'LineString'; coordinates: LngLat[] };
      }
    | {
        type: 'Feature';
        properties: { role: 'start' | 'finish' };
        geometry: { type: 'Point'; coordinates: LngLat };
      }
  )[];
}

/** The line, the start and the finish as one GeoJSON collection; the ends come from the full track, not the thinned one. */
export function routeFeatures(points: LngLat[]): RouteFeatures {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || points.length < 2)
    return { type: 'FeatureCollection', features: [] };
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: thin(points, MAX_ROUTE_VERTICES),
        },
      },
      {
        type: 'Feature',
        properties: { role: 'start' },
        geometry: { type: 'Point', coordinates: first },
      },
      {
        type: 'Feature',
        properties: { role: 'finish' },
        geometry: { type: 'Point', coordinates: last },
      },
    ],
  };
}

/**
 * Which view a track gets: the real map when the extract is installed and the
 * track's box lies inside it, otherwise the flat line. Pure, so every branch is
 * a test: no tiles, too few points, partly or wholly outside the extract.
 */
export function chooseRouteView(
  points: LngLat[],
  extent: { available: boolean; bounds?: Bounds },
): 'map' | 'flat' {
  if (!extent.available || !extent.bounds || points.length < 2) return 'flat';
  const box = boundsOf(points);
  return box && boundsInside(box, extent.bounds) ? 'map' : 'flat';
}
