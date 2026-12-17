#!/usr/bin/env node
/**
 * Fetch demo layers for Sherbrooke (Québec, Canada) from OpenStreetMap via the
 * Overpass API and write them as GeoJSON (EPSG:4326) to public/data/.
 *
 * Data © OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright
 *
 * Usage: node scripts/fetch-osm-data.mjs
 *
 * Simplifications (documented in public/data/README.md):
 *  - schools: every element tagged amenity=school, reduced to its centroid (Point).
 *  - parks: closed ways tagged leisure=park (multipolygon relations are skipped).
 *  - buildings: closed ways tagged building=*, restricted to a downtown bounding box.
 */
import { writeFile, mkdir } from 'node:fs/promises';
import { area as turfArea, polygon as turfPolygon } from '@turf/turf';

const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const OUT_DIR = new URL('../public/data/', import.meta.url);

// south, west, north, east
const CITY_BBOX = [45.33, -72.05, 45.47, -71.8];
const DOWNTOWN_BBOX = [45.392, -71.905, 45.41, -71.875];

const round = (n, d = 6) => Math.round(n * 10 ** d) / 10 ** d;

async function overpass(query, attempts = 6) {
  let wait = 5000;
  for (let i = 0; i < attempts; i++) {
    const url = OVERPASS_URLS[i % OVERPASS_URLS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'geollm-browser-demo-data-script' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (res.ok) return res.json();
      console.warn(`  ${url} -> HTTP ${res.status}, retrying in ${wait / 1000}s`);
    } catch (err) {
      console.warn(`  ${url} -> ${err.message}, retrying in ${wait / 1000}s`);
    }
    await new Promise((r) => setTimeout(r, wait));
    wait *= 2;
  }
  throw new Error('Overpass API unavailable after retries');
}

function ringFromWay(el) {
  const ring = el.geometry.map((p) => [round(p.lon), round(p.lat)]);
  const [f, l] = [ring[0], ring[ring.length - 1]];
  if (f[0] !== l[0] || f[1] !== l[1]) return null; // not closed
  return ring.length >= 4 ? ring : null;
}

function collection(name, features, meta) {
  return { type: 'FeatureCollection', name, metadata: meta, features };
}

const fetchedAt = new Date().toISOString();
const baseMeta = {
  source: 'OpenStreetMap via Overpass API',
  license: 'ODbL 1.0',
  attribution: '© OpenStreetMap contributors',
  crs: 'EPSG:4326',
  fetched_at: fetchedAt,
};

async function schools() {
  const [s, w, n, e] = CITY_BBOX;
  const data = await overpass(`[out:json][timeout:60];nwr["amenity"="school"](${s},${w},${n},${e});out center tags;`);
  const features = data.elements
    .map((el) => {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (lat == null || lon == null) return null;
      const t = el.tags ?? {};
      return {
        type: 'Feature',
        id: `${el.type}/${el.id}`,
        properties: {
          osm_id: `${el.type}/${el.id}`,
          name: t.name ?? null,
          operator: t.operator ?? null,
        },
        geometry: { type: 'Point', coordinates: [round(lon), round(lat)] },
      };
    })
    .filter(Boolean);
  return collection('schools', features, { ...baseMeta, bbox_south_west_north_east: CITY_BBOX, query: 'amenity=school (centroids)' });
}

async function parks() {
  const [s, w, n, e] = CITY_BBOX;
  const data = await overpass(`[out:json][timeout:60];way["leisure"="park"](${s},${w},${n},${e});out geom tags;`);
  const features = data.elements
    .map((el) => {
      const ring = ringFromWay(el);
      if (!ring) return null;
      const poly = turfPolygon([ring]);
      return {
        type: 'Feature',
        id: `way/${el.id}`,
        properties: {
          osm_id: `way/${el.id}`,
          name: el.tags?.name ?? null,
          area_m2: Math.round(turfArea(poly)),
        },
        geometry: poly.geometry,
      };
    })
    .filter(Boolean);
  return collection('parks', features, { ...baseMeta, bbox_south_west_north_east: CITY_BBOX, query: 'leisure=park (closed ways only)' });
}

async function buildings() {
  const [s, w, n, e] = DOWNTOWN_BBOX;
  const data = await overpass(`[out:json][timeout:90];way["building"](${s},${w},${n},${e});out geom tags;`);
  const features = data.elements
    .map((el) => {
      const ring = ringFromWay(el);
      if (!ring) return null;
      const poly = turfPolygon([ring]);
      const t = el.tags ?? {};
      return {
        type: 'Feature',
        id: `way/${el.id}`,
        properties: {
          osm_id: `way/${el.id}`,
          type: t.building === 'yes' ? null : t.building,
          area_m2: Math.round(turfArea(poly)),
        },
        geometry: poly.geometry,
      };
    })
    .filter(Boolean);
  return collection('buildings', features, { ...baseMeta, bbox_south_west_north_east: DOWNTOWN_BBOX, query: 'building=* (closed ways only, downtown bbox)' });
}

await mkdir(OUT_DIR, { recursive: true });
for (const [name, fn] of [['schools', schools], ['parks', parks], ['buildings', buildings]]) {
  const fc = await fn();
  const file = new URL(`${name}.geojson`, OUT_DIR);
  await writeFile(file, JSON.stringify(fc));
  console.log(`${name}: ${fc.features.length} features -> ${file.pathname}`);
  await new Promise((r) => setTimeout(r, 2000)); // be polite with the public Overpass instance
}
