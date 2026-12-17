import { z } from 'zod';
import { collectionBBox } from '../../geo/geometry';
import { defineTool } from '../types';
import { LayerRefSchema } from '../schemas';

export const zoomToLayerTool = defineTool({
  id: 'zoom_to_layer',
  category: 'map',
  description: { en: 'Zoom or center the map on the extent of a layer.', fr: "Zoomer ou centrer la carte sur l'emprise d'une couche." },
  parameters: z.strictObject({ layer: LayerRefSchema }),
  layerParameters: { layer: 'any' },
  resultType: 'map_state',
  constraints: ['The layer must contain at least one geometry.'],
  examples: [
    {
      instruction: { en: 'Zoom to the parks', fr: 'Zoome sur les parcs' },
      command: { operation: 'zoom_to_layer', parameters: { layer: 'parks' } },
    },
  ],
  execute({ layer }, { store, map }) {
    const extent = collectionBBox(store.get(layer)!.data);
    if (!extent) throw new Error(`Layer "${layer}" has no geometry to zoom to`);
    map.fitExtent(extent);
    return { summary: { key: 'result.zoom_to_layer', params: { layer } } };
  },
});
