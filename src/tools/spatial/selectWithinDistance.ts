import { z } from 'zod';
import { WithinDistanceMatcher } from '../../geo/distance';
import { DistanceUnitSchema, toMeters } from '../../geo/units';
import { makeResultLayer } from '../resultLayers';
import { DistanceValueSchema, LayerRefSchema, MAX_DISTANCE_METERS, OutputLayerSchema } from '../schemas';
import { defineTool } from '../types';

const Params = z
  .strictObject({
    source_layer: LayerRefSchema,
    reference_layer: LayerRefSchema,
    distance: DistanceValueSchema,
    unit: DistanceUnitSchema.default('meters'),
    output_layer: OutputLayerSchema.optional(),
  })
  .refine((p) => toMeters(p.distance, p.unit) <= MAX_DISTANCE_METERS, {
    message: `distance must not exceed ${MAX_DISTANCE_METERS} meters`,
    path: ['distance'],
  });

export const selectWithinDistanceTool = defineTool({
  id: 'select_within_distance',
  category: 'spatial',
  description: {
    en: 'Select the features of source_layer located within a distance of reference_layer (e.g. "parks near schools": source_layer=parks, reference_layer=schools).',
    fr: "Sélectionner les entités de source_layer situées à moins d'une distance de reference_layer (ex. « parcs près des écoles » : source_layer=parks, reference_layer=schools).",
  },
  parameters: Params,
  layerParameters: {
    source_layer: ['Point', 'LineString', 'Polygon'],
    reference_layer: ['Point', 'LineString', 'Polygon'],
  },
  outputLayerParameter: 'output_layer',
  defaultOutputLayer: (p) =>
    `${p.source_layer}_near_${p.reference_layer}_${Math.round(toMeters(p.distance, p.unit))}m`.slice(0, 64),
  resultType: 'layer',
  constraints: [
    'Distance is geodesic, measured between geometries (0 when they intersect).',
    'Exact for point/point, point/line and point/polygon; buffer-based (≈0.5 % tolerance) otherwise.',
  ],
  examples: [
    {
      instruction: {
        en: 'Show the parks within 500 meters of schools',
        fr: 'Affiche les parcs à moins de 500 mètres des écoles',
      },
      command: {
        operation: 'select_within_distance',
        parameters: { source_layer: 'parks', reference_layer: 'schools', distance: 500, unit: 'meters' },
      },
    },
  ],
  execute(params, { store }) {
    const source = store.get(params.source_layer)!;
    const reference = store.get(params.reference_layer)!;
    const meters = toMeters(params.distance, params.unit);
    const matcher = new WithinDistanceMatcher(reference.data.features, meters);
    const selected = source.data.features.filter((f) => matcher.matches(f));
    const outputId = params.output_layer!;
    store.add(
      makeResultLayer(
        outputId,
        {
          en: `${source.name.en} ≤ ${meters} m of ${reference.name.en}`,
          fr: `${source.name.fr} à ≤ ${meters} m de ${reference.name.fr}`,
        },
        { type: 'FeatureCollection', features: selected.map((f) => structuredClone(f)) },
      ),
    );
    return {
      summary: {
        key: 'result.select_within_distance',
        params: {
          count: selected.length,
          total: source.data.features.length,
          source: params.source_layer,
          reference: params.reference_layer,
          meters,
          output: outputId,
        },
      },
      values: { count: selected.length, total: source.data.features.length, distance_m: meters },
      createdLayers: [outputId],
    };
  },
});
