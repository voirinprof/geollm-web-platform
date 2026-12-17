/** Builds the same layer store and map context as the browser app, from public/data (Node scripts). */
import { readFileSync } from 'node:fs';
import { sanitizeFeatureCollection } from '../src/data/GeoJsonLoader';
import { buildDemoLayer, DEMO_LAYERS } from '../src/data/demoLayers';
import { LayerStore } from '../src/map/LayerStore';
import { MapContextBuilder } from '../src/map/MapContextBuilder';
import type { MapController } from '../src/tools/types';

export const staticMap: MapController = {
  fitExtent() {},
  getViewState: () => ({ center: [-71.892, 45.402], zoom: 14, extent: [-71.95, 45.38, -71.85, 45.43], projection: 'EPSG:3857' }),
};

export function buildNodeContext() {
  const store = new LayerStore();
  for (const spec of DEMO_LAYERS) {
    const raw = JSON.parse(readFileSync(new URL(`../public/data/${spec.file}`, import.meta.url), 'utf8'));
    store.add(buildDemoLayer(spec, sanitizeFeatureCollection(raw)));
  }
  return { store, map: staticMap, contextBuilder: new MapContextBuilder(store, staticMap) };
}
