import {
  boundsInside,
  boundsOf,
  chooseRouteView,
  fitCamera,
  padBounds,
  routeFeatures,
  thin,
  validPoints,
  type Bounds,
} from '@/lib/mapGeometry';

// Pure geometry for the route map (MZY-629). Fictional tracks near the Berlin extract.

const BERLIN: Bounds = { west: 12.9, south: 52.2, east: 13.95, north: 52.8 };
const track = (n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [13.4 + i * 0.0001, 52.5 + i * 0.0001]);

describe('validPoints', () => {
  it('keeps real fixes as [lng, lat] and drops nulls, NaN, off-globe and (0, 0)', () => {
    const lat = [52.5, null, 52.6, Number.NaN, 91, 0, 52.7];
    const lng = [13.4, 13.5, null, 13.6, 13.7, 0, 13.8];
    expect(validPoints(lat, lng)).toEqual([
      [13.4, 52.5],
      [13.8, 52.7],
    ]);
  });

  it('reads the shorter of two arrays of different length', () => {
    expect(validPoints([52.5, 52.6, 52.7], [13.4])).toEqual([[13.4, 52.5]]);
  });
});

describe('boundsOf and padBounds', () => {
  it('is null for no points and the box for some', () => {
    expect(boundsOf([])).toBeNull();
    expect(
      boundsOf([
        [13.4, 52.5],
        [13.2, 52.6],
        [13.5, 52.4],
      ]),
    ).toEqual({
      west: 13.2,
      east: 13.5,
      south: 52.4,
      north: 52.6,
    });
  });

  it('pads by a fraction of the span on every side', () => {
    const b = padBounds({ west: 13, east: 14, south: 52, north: 53 }, 0.1);
    expect(b.west).toBeCloseTo(12.9);
    expect(b.east).toBeCloseTo(14.1);
    expect(b.south).toBeCloseTo(51.9);
    expect(b.north).toBeCloseTo(53.1);
  });

  it('gives a single point a box of its own, so the camera has a span to fit', () => {
    const b = padBounds(
      { west: 13.4, east: 13.4, south: 52.5, north: 52.5 },
      0.1,
    );
    expect(b.east - b.west).toBeGreaterThan(0);
    expect(b.north - b.south).toBeGreaterThan(0);
  });

  it('stays on the globe', () => {
    const b = padBounds(
      { west: -179.99, east: 179.99, south: -85, north: 85 },
      0.5,
    );
    expect(b.west).toBe(-180);
    expect(b.east).toBe(180);
    expect(b.north).toBeLessThanOrEqual(85.0511);
    expect(b.south).toBeGreaterThanOrEqual(-85.0511);
  });
});

describe('chooseRouteView: inside or outside the extract', () => {
  const extent = { available: true, bounds: BERLIN };

  it('maps a track wholly inside', () => {
    expect(chooseRouteView(track(50) as never, extent)).toBe('map');
  });

  it('keeps the flat line for a track outside, partly outside, and one with a stray far fix', () => {
    expect(
      chooseRouteView(
        [
          [2.35, 48.85],
          [2.36, 48.86],
        ],
        extent,
      ),
    ).toBe('flat'); // Paris
    expect(
      chooseRouteView(
        [
          [13.9, 52.5],
          [14.2, 52.5],
        ],
        extent,
      ),
    ).toBe('flat'); // leaves the east edge
    expect(
      chooseRouteView(
        [
          [13.4, 52.5],
          [13.41, 52.51],
          [8.0, 50.0],
        ],
        extent,
      ),
    ).toBe('flat');
  });

  it('treats the edge as inside', () => {
    expect(boundsInside(BERLIN, BERLIN)).toBe(true);
    expect(boundsInside({ ...BERLIN, east: 13.9501 }, BERLIN)).toBe(false);
  });

  it('keeps the flat line with no tiles installed, no bounds, or fewer than two points', () => {
    expect(chooseRouteView(track(50) as never, { available: false })).toBe(
      'flat',
    );
    expect(chooseRouteView(track(50) as never, { available: true })).toBe(
      'flat',
    );
    expect(chooseRouteView([[13.4, 52.5]], extent)).toBe('flat');
    expect(chooseRouteView([], extent)).toBe('flat');
  });

  it('follows a bigger extract with no code change: the same track maps once the box covers it', () => {
    const paris = [
      [2.35, 48.85],
      [2.36, 48.86],
    ] as [number, number][];
    expect(chooseRouteView(paris, extent)).toBe('flat');
    expect(
      chooseRouteView(paris, {
        available: true,
        bounds: { west: 2, south: 48, east: 3, north: 49 },
      }),
    ).toBe('map');
  });
});

describe('fitCamera', () => {
  it('fits the whole world in a 512 px square at zoom 0 with no padding', () => {
    const c = fitCamera(
      { west: -180, east: 180, south: -85.0511, north: 85.0511 },
      { width: 512, height: 512 },
      { paddingPx: 0 },
    );
    expect(c.zoom).toBeCloseTo(0, 1);
    expect(c.center[0]).toBeCloseTo(0);
    expect(c.center[1]).toBeCloseTo(0);
  });

  it('halving the span adds one zoom level', () => {
    const wide = fitCamera(
      { west: 13, east: 14, south: 52.4, north: 52.5 },
      { width: 400, height: 800 },
      { paddingPx: 0 },
    );
    const half = fitCamera(
      { west: 13, east: 13.5, south: 52.4, north: 52.5 },
      { width: 400, height: 800 },
      { paddingPx: 0 },
    );
    expect(half.zoom - wide.zoom).toBeCloseTo(1, 5);
  });

  it('is limited by the tighter side: a tall route in a wide box is fitted by height', () => {
    const b = { west: 13.4, east: 13.41, south: 52.4, north: 52.6 };
    const tall = fitCamera(b, { width: 800, height: 300 }, { paddingPx: 0 });
    const wideView = fitCamera(
      b,
      { width: 300, height: 800 },
      { paddingPx: 0 },
    );
    expect(tall.zoom).toBeLessThan(wideView.zoom);
  });

  it('keeps padding free: more padding, lower zoom', () => {
    const b = { west: 13.3, east: 13.5, south: 52.4, north: 52.6 };
    const a = fitCamera(b, { width: 390, height: 340 }, { paddingPx: 0 });
    const p = fitCamera(b, { width: 390, height: 340 }, { paddingPx: 40 });
    expect(p.zoom).toBeLessThan(a.zoom);
  });

  it('centres on the box, with the latitude centred in Mercator, not in degrees', () => {
    const c = fitCamera(
      { west: 13, east: 14, south: 52, north: 53 },
      { width: 400, height: 400 },
    );
    expect(c.center[0]).toBeCloseTo(13.5);
    expect(c.center[1]).toBeGreaterThan(52.5); // Mercator stretches the north: the visual middle is a little north
    expect(c.center[1]).toBeLessThan(52.51);
  });

  it('never zooms past the street level for a tiny route, and respects the floor', () => {
    const tiny = fitCamera(
      { west: 13.4, east: 13.40001, south: 52.5, north: 52.50001 },
      { width: 390, height: 340 },
    );
    expect(tiny.zoom).toBe(16);
    const floor = fitCamera(
      { west: -180, east: 180, south: -80, north: 80 },
      { width: 100, height: 100 },
      { minZoom: 2 },
    );
    expect(floor.zoom).toBe(2);
  });

  it('does not blow up on a zero-size box or a zero-size viewport', () => {
    const c = fitCamera(
      { west: 13.4, east: 13.4, south: 52.5, north: 52.5 },
      { width: 0, height: 0 },
    );
    expect(Number.isFinite(c.zoom)).toBe(true);
    expect(c.center).toEqual([13.4, expect.closeTo(52.5, 6)]);
  });
});

describe('thin and routeFeatures', () => {
  it('keeps the first and the last point and the order', () => {
    const t = thin(track(10_000) as never, 100);
    expect(t).toHaveLength(100);
    expect(t[0]).toEqual(track(1)[0]);
    expect(t[99]).toEqual(track(10_000)[9_999]);
  });

  it('returns a short track untouched and refuses a silly maximum', () => {
    const pts = track(5) as never;
    expect(thin(pts, 100)).toBe(pts);
    expect(() => thin(pts, 1)).toThrow(/max must be at least 2.*received 1/);
  });

  it('builds a line plus a start and a finish taken from the full track', () => {
    const f = routeFeatures(track(10_000) as never);
    const types = f.features.map((x) => x.geometry.type);
    expect(types).toEqual(['LineString', 'Point', 'Point']);
    expect(f.features[1]?.properties).toEqual({ role: 'start' });
    expect(f.features[2]?.geometry.coordinates).toEqual(track(10_000)[9_999]);
    const line = f.features[0]?.geometry.coordinates as unknown[];
    expect(line.length).toBeLessThanOrEqual(1500);
  });

  it('has no features for fewer than two points', () => {
    expect(routeFeatures([]).features).toEqual([]);
    expect(routeFeatures([[13.4, 52.5]]).features).toEqual([]);
  });
});
