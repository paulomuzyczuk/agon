#!/bin/sh
# Build the self-hosted basemap (MZY-629): cut a region out of the Protomaps daily
# OpenStreetMap build with `pmtiles extract`. It reads only the byte ranges the region
# needs (about 120 MB for Berlin plus a margin), once, at build time. Nothing is
# downloaded at runtime and the app never contacts the build host.
#
#   sh scripts/extract-map-tiles.sh /path/to/pmtiles 20261229
#   BBOX=2.0,48.5,2.7,49.0 sh scripts/extract-map-tiles.sh /path/to/pmtiles 20261229
#
# $1 the pmtiles binary (download it yourself, check its digest: docs/self-hosting/maps.md)
# $2 a build date listed at https://maps.protomaps.com/builds (they keep the last week)
# BBOX   west,south,east,north in degrees; default Berlin plus a margin
# MAXZOOM default 15, the deepest zoom the basemap has
#
# Adding or changing a region is re-running this with another BBOX: the app reads the
# covered box from the file's header (GET /api/map/extent), so no code changes.
set -eu

BIN="${1:?usage: extract-map-tiles.sh /path/to/pmtiles BUILD_DATE}"
DATE="${2:?usage: extract-map-tiles.sh /path/to/pmtiles BUILD_DATE (YYYYMMDD)}"
BBOX="${BBOX:-12.90,52.20,13.95,52.80}"
MAXZOOM="${MAXZOOM:-15}"

case "$DATE" in
  [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) ;;
  *) echo "extract-map-tiles: BUILD_DATE must be YYYYMMDD, received '$DATE'" >&2; exit 2 ;;
esac

OUT_DIR="$(cd "$(dirname "$0")/.." && pwd)/data/tiles"
mkdir -p "$OUT_DIR"
TMP="$OUT_DIR/basemap.pmtiles.part"
trap 'rm -f "$TMP"' EXIT

# Lowest priority and two download threads: the tower shares this machine.
nice -n 19 "$BIN" extract "https://build.protomaps.com/$DATE.pmtiles" "$TMP" \
  --bbox="$BBOX" --maxzoom="$MAXZOOM" --download-threads=2
"$BIN" verify "$TMP"
mv "$TMP" "$OUT_DIR/basemap.pmtiles"
trap - EXIT
"$BIN" show "$OUT_DIR/basemap.pmtiles" | head -8
du -h "$OUT_DIR/basemap.pmtiles"
