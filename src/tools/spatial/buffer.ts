import { buffer as turfBuffer } from '@turf/turf';
import { z } from 'zod';
import { DistanceUnitSchema, toMeters } from '../../geo/units';
import type { GeoFeature } from '../../types/geo';
import { makeResultLayer } from '../resultLayers';
import { DistanceValueSchema, LayerRefSchema, MAX_DISTANCE_METERS, OutputLayerSchema } from '../schemas';
import { defineTool } from '../types';

const BufferParams = z
  .strictObject({
    layer: LayerRefSchema,
    distance: DistanceValueSchema,
    unit: DistanceUnitSchema.default('meters'),
    output_layer: OutputLayerSchema.optional(),
  })
  .refine((p) => toMeters(p.distance, p.unit) <= MAX_DISTANCE_METERS, {
    message: `distance must not exceed ${MAX_DISTANCE_METERS} meters`,
    path: ['distance'],
  });

export const bufferTool = defineTool({
  id: 'buffer',
  category: 'spatial',
  description: {
    en: 'Create a buffer zone of a given distance around every feature of a layer.',
    fr: 'Créer une zone tampon de distance donnée autour de chaque entité d’une couche.',
  },
  parameters: BufferParams,
  layerParameters: { layer: ['Point', 'LineString', 'Polygon'] },
  outputLayerParameter: 'output_layer',
  defaultOutputLayer: (p) => `${p.layer}_buffer_${Math.round(toMeters(p.distance, p.unit))}m`.slice(0, 64),
  resultType: 'layer',
  constraints: [
    `Distance is geodesic, in meters or kilometers, at most ${MAX_DISTANCE_METERS} m.`,
    'Buffers are not dissolved: one output polygon per input feature.',
  ],
  examples: [
    {
      instruction: {
        en: 'Create a 200 meter buffer around the buildings',
        fr: 'Crée une zone tampon de 200 mètres autour des bâtiments',
      },
      command: { operation: 'buffer', parameters: { layer: 'buildings', distance: 200, unit: 'meters' } },
    },
  ],
  execute(params, { store }) {
    const source = store.get(params.layer)!;
    const meters = toMeters(params.distance, params.unit);
    const outputId = params.output_layer!; // filled in by the validator
    const features: GeoFeature[] = [];
    for (const f of source.data.features) {
      if (!f.geometry) continue;
      // Turf buffers geodesically (local azimuthal equidistant projection).
      const buffered = turfBuffer(f, meters, { units: 'meters' });
      if (!buffered) continue;
      features.push({
        type: 'Feature',
        geometry: buffered.geometry,
        properties: { ...f.properties, source_id: f.id ?? null, buffer_m: meters },
      });
    }
    store.add(
      makeResultLayer(
        outputId,
        { en: `${source.name.en} — buffer ${meters} m`, fr: `${source.name.fr} — tampon ${meters} m` },
        { type: 'FeatureCollection', features },
      ),
    );
    return {
      summary: { key: 'result.buffer', params: { layer: params.layer, meters, count: features.length, output: outputId } },
      values: { count: features.length, distance_m: meters },
      createdLayers: [outputId],
    };
  },
});
