import { collectAttributes, inferGeometryType } from '../geo/geometry';
import type { GeoFeatureCollection, LayerRecord, LocalizedText } from '../types/geo';

const RESULT_COLORS = ['#e6007e', '#ff7f0e', '#9467bd', '#17becf', '#bcbd22', '#d62728'];
let colorIndex = 0;

/** Builds a visible result layer record from a computed feature collection. */
export function makeResultLayer(id: string, name: LocalizedText, data: GeoFeatureCollection): LayerRecord {
  const color = RESULT_COLORS[colorIndex++ % RESULT_COLORS.length]!;
  return {
    id,
    name,
    aliases: [],
    kind: 'result',
    geometryType: inferGeometryType(data),
    attributes: collectAttributes(data),
    data,
    visible: true,
    opacity: 0.8,
    style: { color },
    source: 'analysis',
  };
}
