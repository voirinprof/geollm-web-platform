import type { MapController } from '../tools/types';
import type { LayerStore } from './LayerStore';

export interface LayerContext {
  id: string;
  name: string;
  aliases: string[];
  geometry: string;
  kind: string;
  visible: boolean;
  feature_count: number;
  attributes: string[];
}

export interface MapContext {
  map: { zoom: number; center: [number, number]; projection: string };
  layers: LayerContext[];
}

const MAX_ATTRIBUTES = 20;
const MAX_LABEL = 64;
const clip = (s: string) => (s.length > MAX_LABEL ? s.slice(0, MAX_LABEL) : s);

/**
 * Builds the compact map description that will be given to the language model
 * (Phase 2+). It contains metadata only — never feature geometries or values —
 * and treats names/attributes as data (length-capped, never as instructions).
 */
export class MapContextBuilder {
  constructor(
    private readonly store: LayerStore,
    private readonly map: MapController,
  ) {}

  build(lang: 'en' | 'fr' = 'en'): MapContext {
    const view = this.map.getViewState();
    return {
      map: {
        zoom: Math.round(view.zoom * 10) / 10,
        center: [Math.round(view.center[0] * 1e4) / 1e4, Math.round(view.center[1] * 1e4) / 1e4],
        projection: view.projection,
      },
      layers: this.store.list().map((l) => ({
        id: l.id,
        name: clip(l.name[lang]),
        // Names in both languages are aliases too (the prompt is language-independent).
        aliases: [...new Set([l.name.en, l.name.fr, ...l.aliases].filter((a) => a !== l.name[lang]))].map(clip),
        geometry: l.geometryType,
        kind: l.kind,
        visible: l.visible,
        feature_count: l.data.features.length,
        attributes: l.attributes.slice(0, MAX_ATTRIBUTES).map(clip),
      })),
    };
  }
}
