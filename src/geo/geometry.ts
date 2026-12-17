import { bbox as turfBbox } from '@turf/turf';
import type { BBox, GeoFeatureCollection, GeometryFamily, LayerGeometryType } from '../types/geo';

const FAMILY: Record<string, GeometryFamily> = {
  Point: 'Point',
  MultiPoint: 'Point',
  LineString: 'LineString',
  MultiLineString: 'LineString',
  Polygon: 'Polygon',
  MultiPolygon: 'Polygon',
};

export function geometryFamily(type: string): GeometryFamily | null {
  return FAMILY[type] ?? null;
}

/** Infer the geometry type of a collection: a single family, 'Mixed' or 'Empty'. */
export function inferGeometryType(fc: GeoFeatureCollection): LayerGeometryType {
  let found: GeometryFamily | null = null;
  for (const f of fc.features) {
    if (!f.geometry) continue;
    const fam = geometryFamily(f.geometry.type);
    if (!fam) return 'Mixed'; // GeometryCollection and unknown types
    if (found && found !== fam) return 'Mixed';
    found = fam;
  }
  return found ?? 'Empty';
}

/** Union of property keys across features, in first-seen order. */
export function collectAttributes(fc: GeoFeatureCollection): string[] {
  const keys = new Set<string>();
  for (const f of fc.features) {
    for (const k of Object.keys(f.properties ?? {})) keys.add(k);
  }
  return [...keys];
}

/** Bounding box of a collection in EPSG:4326, or null when it has no geometry. */
export function collectionBBox(fc: GeoFeatureCollection): BBox | null {
  if (!fc.features.some((f) => f.geometry)) return null;
  const b = turfBbox(fc);
  return [b[0], b[1], b[2], b[3]];
}

/**
 * Deliberately *smaller* than the true length of a degree (≈111.2 km on the
 * Turf sphere, up to 111.7 km on the ellipsoid) so that the expansion always
 * over-covers the search distance.
 */
const METERS_PER_DEGREE_LAT = 110_000;

/**
 * Expand a lon/lat bbox by a distance in meters. Used only as a conservative
 * pre-filter (never as a measurement): longitude degrees shrink with latitude,
 * so the expansion uses the latitude farthest from the equator.
 */
export function expandBBoxMeters(b: BBox, meters: number): BBox {
  const dLat = meters / METERS_PER_DEGREE_LAT;
  const maxAbsLat = Math.min(89, Math.max(Math.abs(b[1]), Math.abs(b[3])) + dLat);
  const dLon = meters / (METERS_PER_DEGREE_LAT * Math.cos((maxAbsLat * Math.PI) / 180));
  return [b[0] - dLon, b[1] - dLat, b[2] + dLon, b[3] + dLat];
}

export function bboxesIntersect(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}
