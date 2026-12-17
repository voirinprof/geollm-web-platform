import { fromLonLat, toLonLat, transformExtent } from 'ol/proj';
import type { BBox } from '../types/geo';

/**
 * Coordinate conventions:
 *  - Data and tools:   EPSG:4326, [lon, lat] order (GeoJSON / RFC 7946, Turf).
 *  - Map display:      EPSG:3857 (Web Mercator, meters — but NOT true ground
 *                      meters: scale grows by 1/cos(lat), ≈ ×1.42 at Sherbrooke).
 * All conversions go through these helpers; measurements are never done in 3857.
 */
export const DATA_PROJECTION = 'EPSG:4326';
export const VIEW_PROJECTION = 'EPSG:3857';

export const lonLatToView = (c: [number, number]): [number, number] => fromLonLat(c, VIEW_PROJECTION) as [number, number];
export const viewToLonLat = (c: [number, number]): [number, number] => toLonLat(c, VIEW_PROJECTION) as [number, number];
export const bboxToView = (b: BBox): BBox => transformExtent(b, DATA_PROJECTION, VIEW_PROJECTION) as BBox;
export const viewExtentToBBox = (e: BBox): BBox => transformExtent(e, VIEW_PROJECTION, DATA_PROJECTION) as BBox;
