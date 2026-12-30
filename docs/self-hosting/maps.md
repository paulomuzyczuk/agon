# Map under the route (MZY-629)

The detail pages of a run and a ride draw the GPS track over a real map: OpenStreetMap
vector tiles served by this machine, in the Agon palette, with start and finish markers,
pan and zoom, and fit-to-route on open. No third-party tile host, no API key, and nothing
about the viewed area leaves the tower: the browser asks `/api/map/basemap` on the same
origin, behind the login.

A track outside the installed region, a machine with no tiles, a browser without WebGL
or a map that fails to load keeps the flat route line (`components/RunRoute.tsx`).

## Install the tiles (once, then per region)

The tiles are one PMTiles file, `data/tiles/basemap.pmtiles` (`data/` is git-ignored and
bind-mounted into the app container; **never commit it**). Cut it from the Protomaps daily
OpenStreetMap build with the `pmtiles` command-line tool, which downloads only the byte
ranges the region needs: about 120 MB for Berlin and its surroundings, in under a minute.

1. Download the tool from <https://github.com/protomaps/go-pmtiles/releases> (BSD-3-Clause)
   into a fresh, empty directory and check the SHA-256 the release page shows. Run it from
   somewhere else.
2. Pick a build date from <https://maps.protomaps.com/builds> (the last week is kept).
3. `sh scripts/extract-map-tiles.sh /path/to/pmtiles 20261229`

`BBOX=west,south,east,north` changes the region (default `12.90,52.20,13.95,52.80`, Berlin
plus about 8 km of margin); `MAXZOOM` the depth (default 15, the basemap's deepest).
**Adding or moving a region is this re-extract, not a code change**: the app reads the
covered box from the file's header (`GET /api/map/extent`) and decides per track.
Refresh the file the same way when the roads change; a new file has a new ETag, so devices
drop their cached tiles on their next online visit.

The alternative, Geofabrik's `berlin-latest.osm.pbf` plus a tile builder (Planetiler), was
not used: it costs minutes of heavy CPU and memory for a result the extract gives for free.

## What it costs

- Disk: the extract, about 117 MB for the default region (`du -h data/tiles`).
- A page without a map pays nothing: the map library, the tile reader and the style load
  only when a detail page shows a map (dynamic import).

## Offline

The service worker keeps every byte range the map has read, in its own cache, and serves
them when there is no network (the font files are cached the same way as the app's static files). A route you have opened once opens offline, and so does the
area around it that you panned over. The cache is capped (6 000 ranges); a new extract
empties it on the next online visit.

## Labels and fonts

Street, water and place names are drawn with Noto Sans glyph files shipped in
`public/map-fonts/` (Regular, Medium, Italic; the Latin ranges 0-255, 256-511 and 8192-8447,
about 830 KB), served from the same origin like everything else: the style has no external
URL. A name with a character outside those ranges loses that character, not the map (a
missing glyph file is not a fatal error, `isFatalMapError`). To add a range, download the
same file name from `protomaps/basemaps-assets` (the commit is in `public/map-fonts/README.txt`)
and put it in the folder.

The icon sprite is not used: one-way arrows, road shields and points of interest are left out,
and so are building numbers (`KEPT_LABEL_LAYERS` in `lib/mapStyle.ts` is an allowlist).
Labels are English where the data has an English name and local otherwise, so a Berlin street
keeps its German name.

## Licences and credit

Map data © OpenStreetMap contributors (ODbL), shown on the map. The Protomaps basemap is
an ODbL Produced Work. MapLibre GL JS, `pmtiles` and `@protomaps/basemaps` are BSD-3-Clause.
See `CREDITS.md`.
