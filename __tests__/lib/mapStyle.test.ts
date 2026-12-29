import { BRAND, brandFlavor, buildMapStyle } from '@/lib/mapStyle';

describe('map style (MZY-629)', () => {
  const style = buildMapStyle('https://tower.example/api/map/basemap');

  it('reads the tiles through the PMTiles protocol from the given same-origin URL', () => {
    expect(style.sources.basemap).toMatchObject({
      type: 'vector',
      url: 'pmtiles://https://tower.example/api/map/basemap',
    });
  });

  it('has no external URL: no glyph server, no sprite, no hosted tiles', () => {
    expect(style.glyphs).toBeUndefined();
    expect(style.sprite).toBeUndefined();
    const withoutAttribution = JSON.stringify({ ...style, sources: { ...style.sources, basemap: { ...style.sources.basemap, attribution: '' } } });
    const hosts = [...withoutAttribution.matchAll(/https?:\/\/[^"]+/g)].map((m) => m[0]);
    expect(hosts).toEqual(['https://tower.example/api/map/basemap']);
  });

  it('drops every label and icon layer (they need the third-party font host)', () => {
    expect(style.layers.some((l) => l.type === 'symbol')).toBe(false);
    expect(style.layers.length).toBeGreaterThan(20); // the roads, water and land are there
  });

  it('draws the route in terracotta over everything, with a sage start and a clay-red finish', () => {
    const ids = style.layers.map((l) => l.id);
    expect(ids.slice(-3)).toEqual(['route-casing', 'route-line', 'route-ends']);
    const line = style.layers.find((l) => l.id === 'route-line');
    expect(JSON.stringify(line)).toContain(BRAND.accent);
    expect(BRAND.accent).toBe('#c67139');
    const ends = style.layers.find((l) => l.id === 'route-ends');
    expect(JSON.stringify(ends)).toContain(BRAND.start);
    expect(JSON.stringify(ends)).toContain(BRAND.finish);
  });

  it('credits OpenStreetMap on the map itself (ODbL)', () => {
    const a = (style.sources.basemap as { attribution: string }).attribution;
    expect(a).toContain('OpenStreetMap');
    expect(a).toContain('Protomaps');
  });

  it('puts the warm near-black on the ground', () => {
    expect(brandFlavor().background).toBe('#14120f');
    const bg = style.layers.find((l) => l.type === 'background');
    expect(JSON.stringify(bg)).toContain('#14120f');
  });
});
