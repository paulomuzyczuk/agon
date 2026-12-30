import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import {
  DARK,
  layers as basemapLayers,
  type Flavor,
} from '@protomaps/basemaps';

// The map's look (MZY-629): the Protomaps basemap layers in the Agon palette over
// the self-hosted tiles, with the route on top. Imported only by the map canvas,
// so the style code and the basemaps package stay out of every other page.
//
// Labels use the Noto Sans glyph files shipped in public/map-fonts (Latin ranges,
// SIL OFL), served from the same origin: the style has no external URL. The stock
// Protomaps style points the glyphs and the icon sprite at a third-party host, so
// the sprite is not used at all: every layer that draws an icon (one-way arrows,
// road shields, points of interest) is dropped, and the place dots lose their icon.
// Building numbers are left out too: on a route map they are noise.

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
    // Labels: warm greys on the ground, a ground-coloured halo to keep them legible.
    roads_label_minor: '#a59a88',
    roads_label_minor_halo: BRAND.ground,
    roads_label_major: '#c4b8a3',
    roads_label_major_halo: BRAND.ground,
    ocean_label: '#5d7378',
    subplace_label: '#a59a88',
    subplace_label_halo: BRAND.ground,
    city_label: '#e3d8c4',
    city_label_halo: BRAND.ground,
    state_label: '#8c8272',
    state_label_halo: BRAND.ground,
    country_label: '#8c8272',
  };
}

export const ROUTE_SOURCE = 'route';
export const BASEMAP_SOURCE = 'basemap';

// lang is required by the basemaps package for label layers; 'en' falls back to the local
// name, so a Berlin street keeps its German name and a city its English one.

/** The label layers kept, by id. An allowlist: a new layer in a later basemap release stays out until it is looked at. */
export const KEPT_LABEL_LAYERS = [
  'water_waterway_label',
  'roads_labels_minor',
  'water_label_ocean',
  'earth_label_islands',
  'water_label_lakes',
  'roads_labels_major',
  'places_subplace',
  'places_region',
  'places_locality',
  'places_country',
] as const;

/** The same layer without its icon: an `icon-image` would ask for the sprite this style does not have. */
function withoutIcon(l: LayerSpecification): LayerSpecification {
  if (l.type !== 'symbol' || !l.layout) return l;
  const layout = Object.fromEntries(
    Object.entries(l.layout).filter(([k]) => !k.startsWith('icon-')),
  );
  return { ...l, layout } as LayerSpecification;
}

export function labelLayers(): LayerSpecification[] {
  const kept: readonly string[] = KEPT_LABEL_LAYERS;
  return (
    basemapLayers(BASEMAP_SOURCE, brandFlavor(), {
      labelsOnly: true,
      lang: 'en',
    }) as LayerSpecification[]
  )
    .filter((l) => kept.includes(l.id))
    .map(withoutIcon);
}

/**
 * A map error that means the map cannot be shown (style, tiles) as opposed to one
 * that only costs a label: a glyph file we do not ship (a street name in a script
 * outside the Latin ranges) must not send the whole page back to the flat line.
 */
export function isFatalMapError(message: string): boolean {
  return !message.includes(GLYPH_PATH);
}

export const GLYPH_PATH = '/map-fonts/';

/**
 * The full style. `tilesUrl` is the absolute URL of the tile route and `glyphsUrl`
 * that of the font files (with {fontstack} and {range}), both as the browser sees
 * them: the PMTiles protocol takes the first after "pmtiles://".
 */
export function buildMapStyle(
  tilesUrl: string,
  glyphsUrl: string,
): StyleSpecification {
  const base = basemapLayers(BASEMAP_SOURCE, brandFlavor());
  return {
    version: 8,
    glyphs: glyphsUrl,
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
      ...labelLayers(),
      {
        id: 'route-casing',
        type: 'line',
        source: ROUTE_SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': BRAND.ground,
          'line-width': 7,
          'line-opacity': 0.85,
        },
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
          'circle-color': [
            'match',
            ['get', 'role'],
            'start',
            BRAND.start,
            BRAND.finish,
          ],
          'circle-stroke-color': BRAND.ground,
          'circle-stroke-width': 2.5,
        },
      },
    ],
  };
}
