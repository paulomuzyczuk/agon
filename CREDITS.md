# Credits & Attribution

Agon stands on the shoulders of the open-source fitness / self-tracking ecosystem. This file records
every project whose **ideas, formulas, data, or code** Agon borrows, the license involved, and what
was taken. It is the authoritative attribution ledger; each borrow site in the codebase should also
carry an inline comment pointing back to the relevant entry here.

See `docs/landscape-scan.md` for the full landscape scan and the reasoning behind each choice.

## How to read this file

- **Mode — Reimplemented (idea only):** behavior/strategy reproduced from scratch; **no source
  copied**. Required for copyleft (AGPL/GPL) projects unless Agon itself adopts that license.
- **Mode — Formulas:** mathematical formulas used (not copyrightable); the surrounding project is
  credited as the reference implementation.
- **Mode — Code/dependency:** source copied or the library used directly — only permitted for
  **permissive** licenses (MIT/Apache/BSD), and the original copyright notice is retained.
- **Data:** an openly-licensed dataset is used; attribution follows the data license.

> ⚠️ Licenses below are best-effort reads and **must be confirmed against each repo's `LICENSE`
> before any code is copied.** Projects relicense; dual-licensing exists.

---

## Borrowed features

| #   | Feature in Agon                                                                                                                                | Source project                                                                                                                                                                                                   | License                                                                           | Mode                       | Status       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------- | ------------ |
| 1   | CTL/ATL/TSB training-load math (`fct_training_load_daily`, `lib/trainingLoad.ts`)                                                              | [GoldenCheetah](https://github.com/GoldenCheetah/GoldenCheetah) / [sweatpy](https://github.com/GoldenCheetah/sweatpy)                                                                                            | GPL-2.0 (GoldenCheetah, verified 2026-10-08) / MIT (sweatpy, verified 2026-10-04) | Formulas                   | Shipped      |
| 2   | Rate-limit-aware Fitbit backfill pacing (150 calls/hr)                                                                                         | [fitbit-grafana](https://github.com/arpanghosh8453/fitbit-grafana)                                                                                                                                               | MIT (verify)                                                                      | Reimplemented              | Planned      |
| 3   | `fueling_products` multi-source resolution strategy                                                                                            | [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker)                                                                                                                                              | GPL-3.0                                                                           | Reimplemented              | Planned      |
| 4   | Historical-log importers (FitNotes/Strong/Hevy CSV)                                                                                            | [openGym](https://github.com/DuarteSantos8/openGym)                                                                                                                                                              | verify                                                                            | Reimplemented (schemas)    | Planned      |
| 5   | Progression-rule mini-schema for `planned_sessions`                                                                                            | [Liftosaur / Liftoscript](https://github.com/astashov/liftosaur)                                                                                                                                                 | AGPL-3.0                                                                          | Idea only                  | Planned      |
| 6   | Auditable in-code training-load reference                                                                                                      | [OpenAthlete](https://github.com/openathleteorg/openathlete)                                                                                                                                                     | verify                                                                            | Reference reading          | Planned      |
| 7   | Normalized multi-provider wearable schema                                                                                                      | [Open Wearables](https://github.com/the-momentum/open-wearables)                                                                                                                                                 | MIT                                                                               | Code (adaptable)           | Planned      |
| 8   | Strava streams / FIT / GPX parsing                                                                                                             | [stravalib](https://github.com/hozn/stravalib), [python-fitparse](https://github.com/dtcooper/python-fitparse), [fitdecode](https://github.com/polyvertex/fitdecode), [gpxpy](https://github.com/tkrajina/gpxpy) | Apache-2.0 / MIT                                                                  | Dependency                 | If/when used |
| 9   | Race prediction from best efforts (Riegel + Daniels VDOT, `lib/racePrediction.ts`)                                                             | [GoldenCheetah](https://github.com/GoldenCheetah/GoldenCheetah), [strava-openai-coach](https://github.com/mlamberts78/strava-openai-coach); Riegel (1981) + Daniels' Running Formula (published formulas)        | GPL-2.0 (GoldenCheetah, verified 2026-10-08) / verify                             | Formulas / idea            | Shipped      |
| 10  | Conversational-logging UX bar                                                                                                                  | [SparkyFitness](https://github.com/CodeWithCJ/SparkyFitness)                                                                                                                                                     | verify                                                                            | UX study only              | Reference    |
| 11  | Food-photo → nutrition estimation (future capture)                                                                                             | [nutri-scan](https://github.com/teslakoile/nutri-scan) / [nutri-bot](https://github.com/NikitiusIvanov/nutri-bot) / SparkyFitness                                                                                | verify                                                                            | Idea (future)              | Backlog      |
| 12  | Smart-scale body-metrics ingestion (future)                                                                                                    | [openScale](https://github.com/oliexdev/openScale)                                                                                                                                                               | GPL-3.0                                                                           | Reimplemented (future)     | Backlog      |
| 13  | Target-distance route generation (route builder, `services/routing/`)                                                                          | [OpenRouteService](https://openrouteservice.org/) (`options.round_trip`, Pelias geocoder)                                                                                                                        | LGPL-3.0 (API service; data ODbL)                                                 | Dependency (hosted API)    | Shipped      |
| 14  | Fallback point-to-point routing (`services/routing/osrmProvider.ts`, MZY-215)                                                                  | [OSRM](https://github.com/Project-OSRM/osrm-backend) via the FOSSGIS servers at routing.openstreetmap.de                                                                                                         | BSD-2-Clause (API service; data ODbL)                                             | Dependency (hosted API)    | Shipped      |
| 15  | Area polygons for "through <area>" vias (`services/routing/area.ts`, MZY-215)                                                                  | [Nominatim](https://nominatim.org/) (nominatim.openstreetmap.org)                                                                                                                                                | GPL-2.0 (API service only, no code copied; data ODbL)                             | Dependency (hosted API)    | Shipped      |
| 16  | NP / IF / TSS + mean-maximal power curve (`lib/power.ts`, MZY-269)                                                                             | Allen & Coggan, _Training and Racing with a Power Meter_ (published formulas); [sweatpy](https://github.com/GoldenCheetah/sweatpy) as reference implementation (not copied — Agon is TypeScript)                 | Formulas / MIT (sweatpy)                                                          | Formulas                   | Shipped      |
| 17  | Native Android shell around the PWA (`capacitor.config.ts`, `android/`, `lib/platform.ts`, MZY-274)                                            | [Capacitor](https://github.com/ionic-team/capacitor) (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`)                                                                                                 | MIT (verified 2026-10-07)                                                         | Dependency                 | Shipped      |
| 18  | Native BLE in the Android app (HR strap / CSC sensors, `lib/ble/nativeBluetooth.ts`, MZY-279)                                                  | [@capacitor-community/bluetooth-le](https://github.com/capacitor-community/bluetooth-le)                                                                                                                         | MIT (verified 2026-10-07)                                                         | Dependency                 | Shipped      |
| 19  | Background GPS via a foreground service (`lib/gps/nativeGeolocation.ts`, MZY-281)                                                              | [@capacitor-community/background-geolocation](https://github.com/capacitor-community/background-geolocation) (© James Diacono)                                                                                   | MIT (verified 2026-10-07)                                                         | Dependency                 | Shipped      |
| 20  | GPS elevation gain: RDP ε 20 m + 100 m distance-window average (`lib/elevationGain.ts`, MZY-295)                                               | [gpx.studio](https://github.com/gpxstudio/gpx.studio) (`gpx/src/gpx.ts::_elevationComputation`, `simplify.ts`; MIT notice kept in the ported file)                                                               | MIT (verified 2026-10-08)                                                         | Code (ported)              | Shipped      |
| 21  | Hysteresis ratchet on the elevation series (`lib/elevationGain.ts`, MZY-295; band re-measured at 0.5 m on smoothed data, not their 3 m on raw) | [GoldenCheetah](https://github.com/GoldenCheetah/GoldenCheetah) (`GC_ELEVATION_HYSTERESIS`), [OpenTracks](https://codeberg.org/OpenTracksApp/OpenTracks) (altitude staircase)                                    | GPL-2.0 / Apache-2.0                                                              | Idea only                  | Shipped      |
| 22  | Durable per-sample journal inside the app process, replayed after a kill (`SampleJournalPlugin.java`, `lib/sampleJournal.ts`, MZY-294)         | [OpenTracks](https://codeberg.org/OpenTracksApp/OpenTracks) (`TrackRecordingManager.insertTrackPoint`), [FitoTrack](https://codeberg.org/jannis/FitoTrack) (Room insert per sample)                              | Apache-2.0 / GPL-3.0                                                              | Idea only (no code copied) | Shipped      |
| 23  | Recording-long PARTIAL_WAKE_LOCK with a timeout cap (`RecordingPowerPlugin.java`, `lib/recordingPower.ts`, MZY-280)                            | [OpenTracks](https://codeberg.org/OpenTracksApp/OpenTracks) (`util/SystemUtils.java`), [FitoTrack](https://codeberg.org/jannis/FitoTrack) (`acquire(4h)` cap)                                                    | Apache-2.0 / GPL-3.0                                                              | Idea only (no code copied) | Shipped      |
| 24  | One-time battery-optimisation exemption prompt (`RecordingPowerPlugin.java`, MZY-280)                                                          | [OsmAnd](https://github.com/osmandapp/OsmAnd) (`BatteryOptimizationController`)                                                                                                                                  | GPL-3.0+                                                                          | Idea only                  | Shipped      |
| 25  | Traffic-light / crossing counts for time-trial routes (`services/routing/crossings.ts`) | [Overpass API](https://overpass-api.de/) over OpenStreetMap data | AGPL-3.0 (API service only, no code copied; data ODbL) | Dependency (hosted API) | Shipped |
| 26  | Reminders as phone notifications in the Android app (`lib/deviceNotifications.ts`, `lib/reminderPlan.ts`, MZY-654) | [@capacitor/local-notifications](https://github.com/ionic-team/capacitor-plugins/tree/main/local-notifications) | MIT (verified 2026-12-28) | Dependency | Shipped |

Status: **Planned** = in the build backlog; **Backlog** = later/optional; **Reference** = studied,
nothing borrowed yet; update to **Shipped** with the commit/PR when the borrow lands.

## Data sources

| Dataset                                                                                                                                                              | License         | Attribution requirement                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------- |
| [Bundeslebensmittelschlüssel (BLS)](https://www.blsdb.de/) — German national food DB (Max Rubner-Institut)                                                           | CC BY 4.0       | Attribute the source                                      |
| [Open Food Facts](https://world.openfoodfacts.org/)                                                                                                                  | ODbL (database) | Attribute + share-alike on derived databases              |
| [USDA FoodData Central](https://fdc.nal.usda.gov/)                                                                                                                   | CC0             | None (public domain)                                      |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) — road/path network behind OpenRouteService / OSRM route generation, geocoding, Nominatim area polygons, and Overpass crossing counts | ODbL (database) | "© OpenStreetMap contributors" on any displayed map/route |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) via the [Protomaps basemap](https://docs.protomaps.com/basemaps/downloads) daily build — the vector tiles under the route of a run or ride (MZY-629), cut to Berlin with `pmtiles extract` and served by this machine | ODbL (database); the Protomaps basemap is an ODbL Produced Work | "© OpenStreetMap contributors · Protomaps" shown on the map itself; the tile file is never committed (`data/`, git-ignored) |

## Licensing policy

- Copy **code** only from **permissive** (MIT/Apache/BSD) projects, retaining their license header.
- From **copyleft** (AGPL/GPL) projects, **reimplement the idea** — copying source would obligate
  Agon to adopt AGPL/GPL (and AGPL additionally requires publishing source to network users).
- Mathematical **formulas** (Banister, Riegel, VDOT, e1RM) are free to use regardless of the
  surrounding project's license; credit the reference implementation.

_When a borrow ships, add its commit/PR and flip the row to **Shipped**._

## Libraries (map under the route, MZY-629)

| Library | Use | License | Where |
| --- | --- | --- | --- |
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) | Draws the map and the route on the run and ride detail pages | BSD-3-Clause | `components/RouteMapCanvas.tsx` (dynamic import, only on a page that shows a map) |
| [pmtiles](https://github.com/protomaps/PMTiles) (JS) | Reads the tile archive with HTTP range requests; header parsing on the server | BSD-3-Clause | `components/RouteMapCanvas.tsx`, `services/mapTiles.ts` |
| [@protomaps/basemaps](https://github.com/protomaps/basemaps) | The basemap layer definitions, re-coloured to the Agon palette; its text and icon layers are dropped | BSD-3-Clause | `lib/mapStyle.ts` |
| [Noto Sans](https://github.com/notofonts) glyph files (PBF, Latin ranges) from [protomaps/basemaps-assets](https://github.com/protomaps/basemaps-assets) | Street, water and place names on the route map | SIL Open Font License 1.1 (`public/map-fonts/OFL.txt`) | `public/map-fonts/` |
| [go-pmtiles](https://github.com/protomaps/go-pmtiles) (`pmtiles` CLI) | Build-time tool that cuts the region out of the daily build; not shipped, not a dependency | BSD-3-Clause | `scripts/extract-map-tiles.sh` |

Licences read from each package's npm metadata and the go-pmtiles repository on 2026-12-29.

## Fonts (vendored)

| Font | Use | License | Where |
| --- | --- | --- | --- |
| [Caprasimo](https://fonts.google.com/specimen/Caprasimo) | Display type and the hero number of a card | SIL Open Font License 1.1 | `app/fonts/Caprasimo-latin.woff2` |
| [Figtree](https://fonts.google.com/specimen/Figtree) | Interface type (variable, 300–900) | SIL Open Font License 1.1 | `app/fonts/Figtree-latin.woff2` |

Latin subsets from Google Fonts, self-hosted through `next/font/local` so the PWA works offline and never calls a font CDN. The pairing comes from the Agon design system ("Organic + Agon").
