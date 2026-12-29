import type { StyleSpecification } from 'maplibre-gl';
import { DARK, layers as basemapLayers, type Flavor } from '@protomaps/basemaps';

// The map's look (MZY-629): the Protomaps basemap layers in the Agon palette over
// the self-hosted tiles, with the route on top. Imported only by the map canvas,
// so the style code and the basemaps package stay out of every other page.
//
// No labels. The text layers need a glyph (font) server and the icon layers a
// sprite; the Protomaps styles point both at a third-party host. Every layer of
// type "symbol" is dropped, which leaves the style with no external URL at all.
// Street names are a follow-up that self-hosts the font files.

export const BRAND = {
  ground: '#14120f',
  surface: '#1c1916',
  raised: '#2a251e',
  accent: '#c67139',
  accentText: '#f6a06b',
  start: '#aebf92', // sage, the start marker
  finish: '#d2604e', // clay red, the finish marker
} as const;

/** The dark Protomaps flavor re-coloured to the warm near-black ground. */
export function brandFlavor(): Flavor {
  return {
    ...DARK,
    background: BRAND.ground,
    earth: '#1a1713',
    water: '#0f1518',
    park_a: '#1d231a',
    park_b: '#1d231a',
    wood_a: '#1b2118',
    wood_b: '#1b2118',
    scrub_a: '#1c2018',
    scrub_b: '#1c2018',
    buildings: '#221e19',
    industrial: '#1d1a16',
    pedestrian: '#201c17',
    other: '#2d2821',
    minor_service: '#2d2821',
    minor_a: '#38322a',
    minor_b: '#38322a',
    link: '#443d33',
    major: '#4f473b',
    highway: '#5c5244',
    railway: '#3a342b',
    boundaries: '#3a342b',
  };
}

export const ROUTE_SOURCE = 'route';
export const BASEMAP_SOURCE = 'basemap';

/**
 * The full style. `tilesUrl` is the absolute URL of the tile route, as the
 * browser sees it: the PMTiles protocol takes it after "pmtiles://".
 */
export function buildMapStyle(tilesUrl: string): StyleSpecification {
  const base = basemapLayers(BASEMAP_SOURCE, brandFlavor()).filter(
    (l) => l.type !== 'symbol',
  );
  return {
    version: 8,
    sources: {
      [BASEMAP_SOURCE]: {
        type: 'vector',
        url: `pmtiles://${tilesUrl}`,
        attribution:
          '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · <a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a>',
      },
      [ROUTE_SOURCE]: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
    },
    layers: [
      ...(base as StyleSpecification['layers']),
      {
        id: 'route-casing',
        type: 'line',
        source: ROUTE_SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': BRAND.ground, 'line-width': 7, 'line-opacity': 0.85 },
      },
      {
        id: 'route-line',
        type: 'line',
        source: ROUTE_SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': BRAND.accent, 'line-width': 4 },
      },
      {
        id: 'route-ends',
        type: 'circle',
        source: ROUTE_SOURCE,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 7,
          'circle-color': ['match', ['get', 'role'], 'start', BRAND.start, BRAND.finish],
          'circle-stroke-color': BRAND.ground,
          'circle-stroke-width': 2.5,
        },
      },
    ],
  };
}
