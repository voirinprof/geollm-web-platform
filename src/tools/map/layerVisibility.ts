import { z } from 'zod';
import { defineTool } from '../types';
import { LayerRefSchema } from '../schemas';

export const showLayerTool = defineTool({
  id: 'show_layer',
  category: 'map',
  description: { en: 'Display a layer on the map.', fr: 'Afficher une couche sur la carte.' },
  parameters: z.strictObject({ layer: LayerRefSchema }),
  layerParameters: { layer: 'any' },
  resultType: 'map_state',
  examples: [
    {
      instruction: { en: 'Show the schools', fr: 'Affiche les écoles' },
      command: { operation: 'show_layer', parameters: { layer: 'schools' } },
    },
  ],
  execute({ layer }, { store }) {
    store.update(layer, { visible: true });
    return { summary: { key: 'result.show_layer', params: { layer } } };
  },
});

export const hideLayerTool = defineTool({
  id: 'hide_layer',
  category: 'map',
  description: { en: 'Hide a layer on the map.', fr: 'Masquer une couche de la carte.' },
  parameters: z.strictObject({ layer: LayerRefSchema }),
  layerParameters: { layer: 'any' },
  resultType: 'map_state',
  examples: [
    {
      instruction: { en: 'Hide the buildings layer', fr: 'Masque la couche des bâtiments' },
      command: { operation: 'hide_layer', parameters: { layer: 'buildings' } },
    },
  ],
  execute({ layer }, { store }) {
    store.update(layer, { visible: false });
    return { summary: { key: 'result.hide_layer', params: { layer } } };
  },
});
