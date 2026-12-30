'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import {
  addProtocol,
  Map as MapLibreMap,
  setWorkerUrl,
  type GeoJSONSource,
} from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { useEffect, useRef } from 'react';
import {
  boundsOf,
  fitCamera,
  padBounds,
  routeFeatures,
  type Bounds,
  type LngLat,
} from '@/lib/mapGeometry';
import {
  BRAND,
  buildMapStyle,
  GLYPH_PATH,
  isFatalMapError,
  ROUTE_SOURCE,
} from '@/lib/mapStyle';

// The map itself (MZY-629): MapLibre GL over the tower's own PMTiles file, in the
// Agon palette, the route in terracotta with a sage start and a clay-red finish.
// Only RouteMap.tsx imports this, through a dynamic import. Pan and zoom (two fingers: one
// finger scrolls the page), no
// rotation or tilt (a route map wants north up), fit-to-route on open and on the
// button, panning held inside the extract so nobody scrolls into blank space.
// Street and place names come from the font files in public/map-fonts.

// MapLibre 6 does its tile work in a web worker and finds it next to its own script by default,
// which a bundled app breaks: the phone said "Worker failed to load". `new URL(..., import.meta.url)`
// makes the bundler emit the worker file as a static asset and gives its real URL
// (the documented setup for webpack and Next.js). Set once, before the first map is created.
setWorkerUrl(
  new URL(
    'maplibre-gl/dist/maplibre-gl-worker.mjs',
    import.meta.url,
  ).toString(),
);

let protocolRegistered = false;
function registerPmtiles(): void {
  if (protocolRegistered) return;
  addProtocol('pmtiles', new Protocol().tile);
  protocolRegistered = true;
}

const FIT_PADDING = 0.06;
const FIT_PADDING_PX = 28;

export default function RouteMapCanvas({
  points,
  extent,
  onFail,
}: {
  points: LngLat[];
  extent: Bounds;
  /** Why the map cannot be shown: the page says so under the flat line. */
  onFail: (reason: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;

  useEffect(() => {
    const el = box.current;
    const routeBox = boundsOf(points);
    if (!el || !routeBox) return;
    const fit = padBounds(routeBox, FIT_PADDING);
    const camera = () =>
      fitCamera(
        fit,
        { width: el.clientWidth, height: el.clientHeight },
        { paddingPx: FIT_PADDING_PX },
      );

    let map: MapLibreMap;
    try {
      registerPmtiles();
      map = new MapLibreMap({
        container: el,
        style: buildMapStyle(
          `${window.location.origin}/api/map/basemap`,
          `${window.location.origin}${GLYPH_PATH}{fontstack}/{range}.pbf`,
        ),
        ...camera(),
        maxBounds: [
          [extent.west, extent.south],
          [extent.east, extent.north],
        ],
        maxZoom: 18,
        dragRotate: false,
        touchPitch: false,
        pitchWithRotate: false,
        renderWorldCopies: false,
        // A one-finger drag scrolls the page (the map is a third of the screen: it trapped the
        // scroll on the phone); two fingers move and zoom the map, with MapLibre's own hint.
        cooperativeGestures: true,
        attributionControl: { compact: false },
      });
    } catch (err) {
      // No WebGL, or the library failed to start: the flat line takes over.
      failRef.current(
        `could not start (${err instanceof Error ? err.message : String(err)})`.slice(
          0,
          160,
        ),
      );
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();

    let loaded = false;
    map.on('load', () => {
      loaded = true;
      (map.getSource(ROUTE_SOURCE) as GeoJSONSource).setData(
        routeFeatures(points) as never,
      );
    });
    // Before the first paint an error means the style or the tiles cannot be read:
    // fall back rather than show a blank box. After it, a missed tile is not fatal.
    map.on('error', (e) => {
      const message =
        `${e.error?.message ?? ''} ${(e.error as { url?: string } | undefined)?.url ?? ''}`.trim();
      if (!loaded && isFatalMapError(message))
        failRef.current((message || 'unknown error').slice(0, 160));
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [points, extent]);

  return (
    <div className="route-map" data-testid="route-map">
      <div ref={box} className="route-map-canvas" />
      <button
        type="button"
        className="route-map-fit"
        onClick={() => {
          const el = box.current;
          const routeBox = boundsOf(points);
          if (!el || !routeBox || !mapRef.current) return;
          const c = fitCamera(
            padBounds(routeBox, FIT_PADDING),
            { width: el.clientWidth, height: el.clientHeight },
            { paddingPx: FIT_PADDING_PX },
          );
          mapRef.current.easeTo({
            center: c.center,
            zoom: c.zoom,
            duration: 400,
          });
        }}
        style={{ borderColor: BRAND.accent }}
      >
        Fit route
      </button>
    </div>
  );
}
