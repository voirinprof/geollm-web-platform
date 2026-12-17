# Demo datasets — Sherbrooke, Québec, Canada

| File | Layer id | Geometry | Features | Extent | Attributes |
|---|---|---|---|---|---|
| `schools.geojson` | `schools` | Point | 63 | City bbox 45.33–45.47 N, 72.05–71.80 W | `osm_id`, `name`, `operator` |
| `parks.geojson` | `parks` | Polygon | 110 | City bbox (same) | `osm_id`, `name`, `area_m2` |
| `buildings.geojson` | `buildings` | Polygon | 2642 | Downtown bbox 45.392–45.410 N, 71.905–71.875 W | `osm_id`, `type`, `area_m2` |

- **Source:** OpenStreetMap, via the Overpass API (`scripts/fetch-osm-data.mjs`).
- **Date:** fetched 2026-11-29 (also stored in each file's `metadata.fetched_at`).
- **License:** Open Database License (ODbL) 1.0 — © OpenStreetMap contributors.
  Attribution is required; derived databases must be shared under ODbL.
  https://www.openstreetmap.org/copyright
- **CRS:** EPSG:4326 (WGS 84, lon/lat), coordinates rounded to 6 decimals (~0.1 m).

## Processing and known limitations
- `schools`: every element tagged `amenity=school`, reduced to a point (node position or way
  centroid from Overpass `out center`). OSM includes a few non-K-12 establishments (e.g. a dance school).
- `parks`: closed ways tagged `leisure=park`. **Multipolygon relations are not included.**
- `buildings`: closed ways tagged `building=*` in the downtown bbox only; `type` is the
  `building` tag value (`null` when `building=yes`).
- `area_m2`: geodesic area computed with Turf (`@turf/area`), rounded to the m².
- Empty-in-OSM attributes (`isced:level`, `building:levels`) were dropped.

To refresh: `npm run data:fetch` (public Overpass instances may be busy; the script retries).
