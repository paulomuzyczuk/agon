import { renderToStaticMarkup } from 'react-dom/server';
import { MapUnavailable, RouteMap } from '@/components/RouteMap';
import { RunRoute } from '@/components/RunRoute';

// Static renders of the route views (MZY-629). The decision itself is tested in
// mapGeometry.test.ts; this is what is on the page before it is made, and the flat
// fallback a track outside the extract keeps.

const lat = [52.5, 52.501, 52.502];
const lng = [13.4, 13.401, 13.402];

describe('RouteMap before the extent is known', () => {
  it('renders an empty map-sized box, not the map library and not the flat line', () => {
    const out = renderToStaticMarkup(<RouteMap lat={lat} lng={lng} />);
    expect(out).toContain('class="route-map"');
    expect(out).toContain('aria-busy="true"');
    expect(out).not.toContain('<svg');
    expect(out).not.toContain('maplibre');
  });
});

describe('the flat fallback', () => {
  it('draws the line, a sage start and a clay-red finish, in the terracotta accent', () => {
    const out = renderToStaticMarkup(<RunRoute lat={lat} lng={lng} />);
    expect(out).toContain('<svg');
    expect(out).toContain('aria-label="GPS route"');
    expect(out).toContain('stroke="#c67139"');
    expect(out).toContain('fill="#aebf92"');
    expect(out).toContain('fill="#d2604e"');
  });

  it('says so when there is no usable track', () => {
    const out = renderToStaticMarkup(<RunRoute lat={[null, 52.5]} lng={[13.4, null]} />);
    expect(out).toContain('No GPS route for this run.');
    expect(out).not.toContain('<svg');
  });
});

describe('when the map was expected and failed', () => {
  it('says why under the flat line, so a phone with no devtools can report it', () => {
    const out = renderToStaticMarkup(<MapUnavailable reason="could not start (WebGL2 not supported)" />);
    expect(out).toContain('data-testid="map-unavailable"');
    expect(out).toContain('Map unavailable: could not start (WebGL2 not supported)');
  });
});
