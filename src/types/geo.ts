import type { Feature, FeatureCollection, Geometry } from 'geojson';

/** Simplified geometry family of a layer (Multi* variants map to their base type). */
export type GeometryFamily = 'Point' | 'LineString' | 'Polygon';
export type LayerGeometryType = GeometryFamily | 'Mixed' | 'Empty';

export type GeoFeature = Feature<Geometry, Record<string, unknown>>;
export type GeoFeatureCollection = FeatureCollection<Geometry, Record<string, unknown>>;

/** [minLon, minLat, maxLon, maxLat] in EPSG:4326. */
export type BBox = [number, number, number, number];

export type LayerKind = 'base' | 'result';

export interface LocalizedText {
  en: string;
  fr: string;
}

export interface LayerStyle {
  /** CSS hex color, e.g. "#1f77b4". */
  color: string;
}

/**
 * A layer as known by the application. `data` is always stored in EPSG:4326
 * (GeoJSON / RFC 7946); the map renders it in EPSG:3857.
 */
export interface LayerRecord {
  id: string;
  name: LocalizedText;
  /** Multilingual exact-match aliases (see LayerResolver). */
  aliases: string[];
  kind: LayerKind;
  geometryType: LayerGeometryType;
  attributes: string[];
  data: GeoFeatureCollection;
  visible: boolean;
  opacity: number;
  style: LayerStyle;
  /** Provenance note shown in the UI (source, license). */
  source?: string;
}
