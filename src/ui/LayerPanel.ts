import { collectionBBox } from '../geo/geometry';
import type { LayerStore } from '../map/LayerStore';
import type { MapController } from '../tools/types';
import type { LayerRecord } from '../types/geo';
import { el } from './dom';
import { getLang, onLangChange, t } from './i18n';

interface Row {
  root: HTMLElement;
  visible: HTMLInputElement;
  name: HTMLElement;
  count: HTMLElement;
  opacity: HTMLInputElement;
  color: HTMLInputElement;
}

/** Left panel: layer list with visibility, opacity, color, count and zoom. */
export class LayerPanel {
  private readonly rows = new Map<string, Row>();
  private readonly list: HTMLElement;

  constructor(
    container: HTMLElement,
    private readonly store: LayerStore,
    private readonly map: MapController,
  ) {
    this.list = el('ul', { class: 'layer-list', 'data-testid': 'layer-list' });
    container.append(this.list);
    for (const l of store.list()) this.addRow(l);
    store.subscribe((e) => {
      if (e.type === 'added') this.addRow(e.layer);
      else if (e.type === 'removed') this.removeRow(e.id);
      else this.updateRow(e.layer);
    });
    onLangChange(() => { for (const l of store.list()) this.updateRow(l); });
  }

  private addRow(layer: LayerRecord): void {
    const visible = el('input', { type: 'checkbox', 'aria-label': layer.id });
    visible.addEventListener('change', () => this.store.update(layer.id, { visible: visible.checked }));

    const opacity = el('input', { type: 'range', min: '0', max: '1', step: '0.05', class: 'opacity' });
    opacity.addEventListener('input', () => this.store.update(layer.id, { opacity: Number(opacity.value) }));

    const color = el('input', { type: 'color', class: 'swatch' });
    color.addEventListener('input', () => this.store.update(layer.id, { style: { color: color.value } }));

    const zoom = el('button', { class: 'icon-btn', type: 'button' }, '⤢');
    zoom.addEventListener('click', () => {
      const b = collectionBBox(this.store.get(layer.id)!.data);
      if (b) this.map.fitExtent(b);
    });

    const actions = el('span', { class: 'layer-actions' }, zoom);
    if (layer.kind === 'result') {
      const remove = el('button', { class: 'icon-btn', type: 'button' }, '✕');
      remove.addEventListener('click', () => this.store.remove(layer.id));
      actions.append(remove);
    }

    const name = el('span', { class: 'layer-name' });
    const count = el('span', { class: 'layer-meta' });
    const root = el(
      'li',
      { class: `layer-row ${layer.kind}`, 'data-layer-id': layer.id },
      el('div', { class: 'layer-head' }, color, el('label', {}, visible, name), actions),
      el('div', { class: 'layer-sub' }, count, opacity),
    );
    const row: Row = { root, visible, name, count, opacity, color };
    this.rows.set(layer.id, row);
    this.list.append(root);
    this.updateRow(layer);
  }

  private updateRow(layer: LayerRecord): void {
    const row = this.rows.get(layer.id);
    if (!row) return;
    row.visible.checked = layer.visible;
    row.opacity.value = String(layer.opacity);
    row.color.value = layer.style.color;
    row.name.textContent = layer.name[getLang()];
    const kind = layer.kind === 'result' ? ` · ${t('layers.result')}` : '';
    row.count.textContent = `${layer.id} · ${layer.geometryType} · ${t('layers.features', { count: layer.data.features.length })}${kind}`;
    row.opacity.title = t('layers.opacity');
    row.color.title = t('layers.color');
    const [zoom, remove] = row.root.querySelectorAll<HTMLButtonElement>('.icon-btn');
    if (zoom) zoom.title = t('layers.zoom');
    if (remove) remove.title = t('layers.remove');
  }

  private removeRow(id: string): void {
    this.rows.get(id)?.root.remove();
    this.rows.delete(id);
  }
}
