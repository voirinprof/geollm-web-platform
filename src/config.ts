/**
 * Application-wide constants and safety limits.
 * Every value coming from a user or (later) from a language model is untrusted;
 * these limits bound the work the application accepts to do.
 */
export const LIMITS = {
  /** Maximum length of a natural-language instruction. */
  maxInstructionChars: 500,
  /** Maximum length of a raw command text (manual JSON or model output). */
  maxCommandChars: 8_000,
  /** Maximum JSON nesting depth accepted by the parser. */
  maxJsonDepth: 8,
  /** Maximum size of a GeoJSON file loaded or imported. */
  maxGeoJsonBytes: 20 * 1024 * 1024,
  /** Maximum number of features in a single layer. */
  maxFeaturesPerLayer: 50_000,
  /** Maximum buffer / search distance, in meters. */
  maxDistanceMeters: 50_000,
  /** Maximum number of layers (base + results). */
  maxLayers: 50,
  /** Number of execution reports kept in the diagnostics log. */
  maxDiagnostics: 100,
} as const;

/** Initial map view: downtown Sherbrooke, Québec (EPSG:4326 lon/lat). */
export const INITIAL_VIEW = {
  center: [-71.892, 45.402] as [number, number],
  zoom: 14,
};

/** Data directory resolved against Vite's base URL (works on GitHub Pages sub-paths). */
export const DATA_BASE_URL = `${import.meta.env?.BASE_URL ?? '/'}data/`;
