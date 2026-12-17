import GeoJSON from 'ol/format/GeoJSON';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Circle, Fill, Stroke, Style } from 'ol/style';
import type OlMap from 'ol/Map';
import type { LayerRecord } from '../types/geo';
import type { LayerStore } from './LayerStore';
import { DATA_PROJECTION, VIEW_PROJECTION } from './projection';

const format = new GeoJSON({ dataProjection: DATA_PROJECTION, featureProjection: VIEW_PROJECTION });

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function styleFor(layer: LayerRecord): Style {
  const color = layer.style.color;
  const isResult = layer.kind === 'result';
  return new Style({
    image: new Circle({
      radius: isResult ? 7 : 5,
      fill: new Fill({ color }),
      stroke: new Stroke({ color: '#fff', width: 1.5 }),
    }),
    fill: new Fill({ color: withAlpha(color, isResult ? 0.25 : 0.35) }),
    stroke: new Stroke({ color, width: isResult ? 2.5 : 1 }),
  });
}

/**
 * Mirrors the LayerStore into OpenLayers vector layers (one-way sync).
 * GeoJSON (EPSG:4326) is reprojected to EPSG:3857 for display only.
 */
export class LayerManager {
  private readonly olLayers = new Map<string, VectorLayer>();

  constructor(
    private readonly map: OlMap,
    store: LayerStore,
  ) {
    for (const l of store.list()) this.add(l);
    store.subscribe((e) => {
      if (e.type === 'added') this.add(e.layer);
      else if (e.type === 'removed') this.remove(e.id);
      else this.sync(e.layer);
    });
  }

  private add(layer: LayerRecord): void {
    const source = new VectorSource({ features: format.readFeatures(layer.data) });
    const ol = new VectorLayer({
      source,
      style: styleFor(layer),
      properties: { id: layer.id },
      // Result layers are drawn above base layers.
      zIndex: layer.kind === 'result' ? 100 + this.olLayers.size : 10 + this.olLayers.size,
    });
    this.olLayers.set(layer.id, ol);
    this.map.addLayer(ol);
    this.sync(layer);
  }

  private remove(id: string): void {
    const ol = this.olLayers.get(id);
    if (!ol) return;
    this.map.removeLayer(ol);
    this.olLayers.delete(id);
  }

  private sync(layer: LayerRecord): void {
    const ol = this.olLayers.get(layer.id);
    if (!ol) return;
    ol.setVisible(layer.visible);
    ol.setOpacity(layer.opacity);
    ol.setStyle(styleFor(layer));
  }

  /** Returns the store id of the OpenLayers layer, if it is a managed vector layer. */
  idOf(olLayer: unknown): string | undefined {
    for (const [id, l] of this.olLayers) if (l === olLayer) return id;
    return undefined;
  }
}
