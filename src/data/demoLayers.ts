import { DATA_BASE_URL } from '../config';
import type { GeoFeatureCollection, LayerRecord, LocalizedText } from '../types/geo';
import { analyzeCollection, fetchGeoJson } from './GeoJsonLoader';

export interface DemoLayerSpec {
  id: string;
  file: string;
  name: LocalizedText;
  /**
   * Exact-match aliases (FR/EN). Only true synonyms in this dataset's context:
   * e.g. "maisons" is NOT an alias of buildings, since most downtown buildings
   * are not houses.
   */
  aliases: string[];
  color: string;
  visible: boolean;
}

export const DEMO_LAYERS: DemoLayerSpec[] = [
  {
    id: 'schools',
    file: 'schools.geojson',
    name: { en: 'Schools', fr: 'Écoles' },
    aliases: ['school', 'schools', 'école', 'écoles', 'établissements scolaires', 'établissement scolaire'],
    color: '#1f77b4',
    visible: true,
  },
  {
    id: 'parks',
    file: 'parks.geojson',
    name: { en: 'Parks', fr: 'Parcs' },
    aliases: ['park', 'parks', 'parc', 'parcs', 'espaces verts', 'espace vert', 'green spaces'],
    color: '#2ca02c',
    visible: true,
  },
  {
    id: 'buildings',
    file: 'buildings.geojson',
    name: { en: 'Buildings', fr: 'Bâtiments' },
    aliases: ['building', 'buildings', 'bâtiment', 'bâtiments', 'édifices', 'édifice'],
    color: '#7f7f7f',
    visible: true,
  },
];

const SOURCE = '© OpenStreetMap contributors (ODbL)';

export async function loadDemoLayer(spec: DemoLayerSpec): Promise<LayerRecord> {
  return buildDemoLayer(spec, await fetchGeoJson(`${DATA_BASE_URL}${spec.file}`));
}

/** Builds the layer record from already-sanitized data (also used by Node scripts). */
export function buildDemoLayer(spec: DemoLayerSpec, data: GeoFeatureCollection): LayerRecord {
  const report = analyzeCollection(data);
  return {
    id: spec.id,
    name: spec.name,
    aliases: spec.aliases,
    kind: 'base',
    geometryType: report.geometryType,
    attributes: report.attributes,
    data,
    visible: spec.visible,
    opacity: 1,
    style: { color: spec.color },
    source: SOURCE,
  };
}
