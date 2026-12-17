import { LIMITS } from '../config';
import type { LayerRecord } from '../types/geo';

export type LayerStoreEvent =
  | { type: 'added'; layer: LayerRecord }
  | { type: 'removed'; id: string }
  | { type: 'updated'; layer: LayerRecord };

type Listener = (event: LayerStoreEvent) => void;

export const LAYER_ID_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Renderer-independent source of truth for layers. Tools mutate layers only
 * through this store; the OpenLayers LayerManager subscribes and mirrors it.
 * Keeping it free of OpenLayers makes every tool unit-testable in Node.
 */
export class LayerStore {
  private readonly layers = new Map<string, LayerRecord>();
  private readonly listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: LayerStoreEvent): void {
    for (const l of this.listeners) l(event);
  }

  /** Adds a layer, or replaces an existing *result* layer with the same id. */
  add(layer: LayerRecord): void {
    if (!LAYER_ID_PATTERN.test(layer.id)) throw new Error(`Invalid layer id "${layer.id}"`);
    if (layer.data.features.length > LIMITS.maxFeaturesPerLayer) {
      throw new Error(`Layer "${layer.id}" exceeds ${LIMITS.maxFeaturesPerLayer} features`);
    }
    const existing = this.layers.get(layer.id);
    if (existing) {
      if (existing.kind !== 'result' || layer.kind !== 'result') {
        throw new Error(`Layer "${layer.id}" already exists`);
      }
      this.layers.delete(layer.id);
      this.emit({ type: 'removed', id: layer.id });
    } else if (this.layers.size >= LIMITS.maxLayers) {
      throw new Error(`Too many layers (max ${LIMITS.maxLayers})`);
    }
    this.layers.set(layer.id, layer);
    this.emit({ type: 'added', layer });
  }

  remove(id: string): boolean {
    const ok = this.layers.delete(id);
    if (ok) this.emit({ type: 'removed', id });
    return ok;
  }

  get(id: string): LayerRecord | undefined {
    return this.layers.get(id);
  }

  has(id: string): boolean {
    return this.layers.has(id);
  }

  list(): LayerRecord[] {
    return [...this.layers.values()];
  }

  update(id: string, patch: Partial<Pick<LayerRecord, 'visible' | 'opacity' | 'style'>>): LayerRecord {
    const layer = this.layers.get(id);
    if (!layer) throw new Error(`Unknown layer "${id}"`);
    if (patch.opacity !== undefined) patch.opacity = Math.min(1, Math.max(0, patch.opacity));
    Object.assign(layer, patch);
    this.emit({ type: 'updated', layer });
    return layer;
  }
}
