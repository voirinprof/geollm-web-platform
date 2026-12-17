import { z } from 'zod';
import { defineTool } from '../types';
import { LayerRefSchema } from '../schemas';

export const countFeaturesTool = defineTool({
  id: 'count_features',
  category: 'statistics',
  description: { en: 'Count the features of a layer.', fr: "Compter les entités d'une couche." },
  parameters: z.strictObject({ layer: LayerRefSchema }),
  layerParameters: { layer: 'any' },
  resultType: 'count',
  examples: [
    {
      instruction: { en: 'How many schools are there?', fr: "Combien y a-t-il d'écoles ?" },
      command: { operation: 'count_features', parameters: { layer: 'schools' } },
    },
  ],
  execute({ layer }, { store }) {
    const count = store.get(layer)!.data.features.length;
    return { summary: { key: 'result.count_features', params: { layer, count } }, values: { count } };
  },
});
