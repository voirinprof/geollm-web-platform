import type { Geometry, Position } from 'geojson';
import { LIMITS } from '../config';
import { collectAttributes, collectionBBox, geometryFamily, inferGeometryType } from '../geo/geometry';
import type { BBox, GeoFeatureCollection, LayerGeometryType } from '../types/geo';

export interface CollectionReport {
  featureCount: number;
  geometryType: LayerGeometryType;
  attributes: string[];
  bbox: BBox | null;
  /** Number of features with a null/undefined value, per attribute. */
  missingValues: Record<string, number>;
  /** Number of features whose geometry failed basic validity checks. */
  invalidGeometries: number;
}

const validPosition = (p: Position) =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
  Math.abs(p[0]!) <= 180 && Math.abs(p[1]!) <= 90;

const validRing = (ring: Position[]) => {
  if (ring.length < 4 || !ring.every(validPosition)) return false;
  const [a, b] = [ring[0]!, ring[ring.length - 1]!];
  return a[0] === b[0] && a[1] === b[1];
};

/** Structural validity checks (EPSG:4326 lon/lat ranges, closed rings). */
export function isGeometryValid(g: Geometry | null): boolean {
  if (!g) return false;
  switch (g.type) {
    case 'Point': return validPosition(g.coordinates);
    case 'MultiPoint': return g.coordinates.length > 0 && g.coordinates.every(validPosition);
    case 'LineString': return g.coordinates.length >= 2 && g.coordinates.every(validPosition);
    case 'MultiLineString': return g.coordinates.length > 0 && g.coordinates.every((l) => l.length >= 2 && l.every(validPosition));
    case 'Polygon': return g.coordinates.length > 0 && g.coordinates.every(validRing);
    case 'MultiPolygon': return g.coordinates.length > 0 && g.coordinates.every((p) => p.length > 0 && p.every(validRing));
    default: return false;
  }
}

export function analyzeCollection(fc: GeoFeatureCollection): CollectionReport {
  const attributes = collectAttributes(fc);
  const missingValues: Record<string, number> = Object.fromEntries(attributes.map((a) => [a, 0]));
  let invalidGeometries = 0;
  for (const f of fc.features) {
    for (const a of attributes) if (f.properties?.[a] == null) missingValues[a]!++;
    if (!isGeometryValid(f.geometry)) invalidGeometries++;
  }
  return {
    featureCount: fc.features.length,
    geometryType: inferGeometryType(fc),
    attributes,
    bbox: collectionBBox(fc),
    missingValues,
    invalidGeometries,
  };
}

/**
 * Checks that an untrusted JSON value is a GeoJSON FeatureCollection with
 * supported geometry types, and drops features with invalid geometries.
 */
export function sanitizeFeatureCollection(value: unknown): GeoFeatureCollection {
  const v = value as { type?: unknown; features?: unknown };
  if (!v || v.type !== 'FeatureCollection' || !Array.isArray(v.features)) {
    throw new Error('Not a GeoJSON FeatureCollection');
  }
  if (v.features.length > LIMITS.maxFeaturesPerLayer) {
    throw new Error(`Too many features (${v.features.length} > ${LIMITS.maxFeaturesPerLayer})`);
  }
  const features = v.features
    .filter((f: { type?: unknown; geometry?: Geometry | null }) =>
      f?.type === 'Feature' && f.geometry && geometryFamily(f.geometry.type) && isGeometryValid(f.geometry))
    .map((f: { id?: string | number; geometry: Geometry; properties?: Record<string, unknown> | null }) => ({
      type: 'Feature' as const,
      ...(f.id !== undefined ? { id: f.id } : {}),
      geometry: f.geometry,
      properties: f.properties && typeof f.properties === 'object' ? f.properties : {},
    }));
  return { type: 'FeatureCollection', features };
}

export async function fetchGeoJson(url: string): Promise<GeoFeatureCollection> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} while loading ${url}`);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > LIMITS.maxGeoJsonBytes) throw new Error(`${url} is too large (${length} bytes)`);
  const text = await res.text();
  if (text.length > LIMITS.maxGeoJsonBytes) throw new Error(`${url} is too large`);
  return sanitizeFeatureCollection(JSON.parse(text));
}
