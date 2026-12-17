import {
  bbox as turfBbox,
  booleanIntersects,
  buffer as turfBuffer,
  distance as turfDistance,
  pointToLineDistance,
  pointToPolygonDistance,
} from '@turf/turf';
import type { Feature, LineString, Point, Polygon, MultiPolygon, Geometry } from 'geojson';
import type { BBox, GeoFeature } from '../types/geo';
import { bboxesIntersect, expandBBoxMeters } from './geometry';

/**
 * All inputs are GeoJSON in EPSG:4326 (lon, lat). Distances are geodesic and
 * expressed in meters; degrees are never interpreted as meters.
 */

const isPoint = (g: Geometry): g is Point => g.type === 'Point';
const isLine = (g: Geometry): g is LineString => g.type === 'LineString';
const isAreal = (g: Geometry): g is Polygon | MultiPolygon => g.type === 'Polygon' || g.type === 'MultiPolygon';

/**
 * Exact geodesic distance (meters) when one geometry is a Point and the other
 * a Point, LineString or (Multi)Polygon. Returns null for other combinations.
 * A point inside a polygon has distance 0.
 */
export function exactDistanceMeters(a: Geometry, b: Geometry): number | null {
  if (isPoint(a) && isPoint(b)) return turfDistance(a, b, { units: 'meters' });
  if (isPoint(b) && !isPoint(a)) return exactDistanceMeters(b, a);
  if (!isPoint(a)) return null;
  if (isLine(b)) return pointToLineDistance(a, b, { units: 'meters' });
  if (isAreal(b)) return Math.max(0, pointToPolygonDistance(a, b, { units: 'meters' }));
  return null;
}

/** Spatial index entry for one reference feature. */
interface Reference {
  geometry: Geometry;
  searchBox: BBox;
  /** Lazily computed buffer (fallback for non-point combinations). */
  buffered?: Feature<Polygon | MultiPolygon> | null;
}

/**
 * Tests whether features lie within `meters` of any reference feature.
 *
 * Strategy:
 *  1. bbox pre-filter (reference bbox expanded by the distance);
 *  2. exact geodesic distance when one side is a Point;
 *  3. otherwise intersection with a geodesic buffer of the reference
 *     (Turf buffers in a local azimuthal equidistant projection; polygonal
 *     approximation error ≈ r·(1 − cos(π/32)) ≈ 0.5 % of the distance).
 */
export class WithinDistanceMatcher {
  private readonly refs: Reference[];

  constructor(
    references: GeoFeature[],
    private readonly meters: number,
  ) {
    this.refs = references
      .filter((f) => f.geometry)
      .map((f) => {
        const b = turfBbox(f);
        return { geometry: f.geometry, searchBox: expandBBoxMeters([b[0], b[1], b[2], b[3]], meters) };
      });
  }

  matches(feature: GeoFeature): boolean {
    if (!feature.geometry) return false;
    const b = turfBbox(feature);
    const box: BBox = [b[0], b[1], b[2], b[3]];
    for (const ref of this.refs) {
      if (!bboxesIntersect(box, ref.searchBox)) continue;
      const exact = exactDistanceMeters(feature.geometry, ref.geometry);
      if (exact !== null) {
        if (exact <= this.meters) return true;
        continue;
      }
      if (booleanIntersects(feature.geometry, ref.geometry)) return true;
      if (ref.buffered === undefined) {
        ref.buffered = (turfBuffer(ref.geometry, this.meters, { units: 'meters' }) as Feature<Polygon | MultiPolygon> | undefined) ?? null;
      }
      if (ref.buffered && booleanIntersects(feature.geometry, ref.buffered)) return true;
    }
    return false;
  }
}
