import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import {
  BRAND,
  KEPT_LABEL_LAYERS,
  brandFlavor,
  buildMapStyle,
  isFatalMapError,
  labelLayers,
} from '@/lib/mapStyle';

const TILES = 'https://tower.example/api/map/basemap';
const GLYPHS = 'https://tower.example/map-fonts/{fontstack}/{range}.pbf';
const FONT_DIR = join(process.cwd(), 'public/map-fonts');

describe('map style (MZY-629)', () => {
  const style = buildMapStyle(TILES, GLYPHS);

  it('reads the tiles through the PMTiles protocol from the given same-origin URL', () => {
    expect(style.sources.basemap).toMatchObject({
      type: 'vector',
      url: `pmtiles://${TILES}`,
    });
  });

  it('has no external URL beyond the two same-origin ones: no hosted glyphs, no sprite, no hosted tiles', () => {
    expect(style.glyphs).toBe(GLYPHS);
    expect(style.sprite).toBeUndefined();
    const noAttribution = JSON.stringify({
      ...style,
      sources: {
        ...style.sources,
        basemap: { ...style.sources.basemap, attribution: '' },
      },
    });
    const hosts = [...noAttribution.matchAll(/https?:\/\/[^"]+/g)]
      .map((m) => m[0])
      .sort();
    expect(hosts).toEqual([GLYPHS, TILES].sort());
  });

  it('draws names but no icons: none of the layers asks for the sprite', () => {
    const symbols = style.layers.filter((l) => l.type === 'symbol');
    expect(symbols.map((l) => l.id).sort()).toEqual(
      [...KEPT_LABEL_LAYERS].sort(),
    );
    for (const l of symbols) {
      const layout = 'layout' in l ? (l.layout ?? {}) : {};
      expect(Object.keys(layout).filter((k) => k.startsWith('icon-'))).toEqual(
        [],
      );
      expect(layout['text-field']).toBeDefined();
    }
  });

  it('leaves out the layers that need icons or add noise: one-way arrows, shields, points of interest, building numbers', () => {
    const ids = style.layers.map((l) => l.id);
    for (const gone of [
      'roads_oneway',
      'roads_shields',
      'pois',
      'address_label',
    ])
      expect(ids).not.toContain(gone);
    expect(labelLayers()).toHaveLength(KEPT_LABEL_LAYERS.length);
  });

  it('asks only for fonts that ship in public/map-fonts, each with the Latin ranges', () => {
    const shipped = readdirSync(FONT_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    const asked = new Set<string>();
    for (const l of style.layers) {
      const layout =
        'layout' in l ? ((l.layout ?? {}) as Record<string, unknown>) : {};
      // The Devanagari fallback is named inside a script switch; Latin-only by design, so not shipped.
      for (const m of JSON.stringify(layout['text-font'] ?? []).matchAll(
        /Noto Sans (?!Devanagari)[A-Za-z]+/g,
      ))
        asked.add(m[0]);
    }
    expect(asked.size).toBeGreaterThan(0);
    for (const font of asked) {
      expect(shipped).toContain(font);
      for (const range of ['0-255', '256-511', '8192-8447']) {
        expect(existsSync(join(FONT_DIR, font, `${range}.pbf`))).toBe(true);
      }
    }
  });

  it('ships the font licence next to the fonts', () => {
    expect(existsSync(join(FONT_DIR, 'OFL.txt'))).toBe(true);
  });

  it('draws the route in terracotta over everything, with a sage start and a clay-red finish', () => {
    const ids = style.layers.map((l) => l.id);
    expect(ids.slice(-3)).toEqual(['route-casing', 'route-line', 'route-ends']);
    expect(
      JSON.stringify(style.layers.find((l) => l.id === 'route-line')),
    ).toContain(BRAND.accent);
    expect(BRAND.accent).toBe('#c67139');
    const ends = JSON.stringify(
      style.layers.find((l) => l.id === 'route-ends'),
    );
    expect(ends).toContain(BRAND.start);
    expect(ends).toContain(BRAND.finish);
  });

  it('credits OpenStreetMap on the map itself (ODbL)', () => {
    const a = (style.sources.basemap as { attribution: string }).attribution;
    expect(a).toContain('OpenStreetMap');
    expect(a).toContain('Protomaps');
  });

  it('puts the warm near-black ground under the map and on the label halos', () => {
    expect(brandFlavor().background).toBe('#14120f');
    expect(brandFlavor().roads_label_minor_halo).toBe('#14120f');
    expect(
      JSON.stringify(style.layers.find((l) => l.type === 'background')),
    ).toContain('#14120f');
  });
});

describe('isFatalMapError', () => {
  it('lets a missing glyph file cost a label, not the map', () => {
    expect(
      isFatalMapError(
        'Failed to load https://tower.example/map-fonts/Noto%20Sans%20Regular/512-767.pbf: 404',
      ),
    ).toBe(false);
  });

  it('treats a style, tile or archive error as fatal', () => {
    expect(isFatalMapError('Bad response code: 401')).toBe(true);
    expect(isFatalMapError('Server returned no content-length header')).toBe(
      true,
    );
    expect(isFatalMapError('')).toBe(true);
  });
});
