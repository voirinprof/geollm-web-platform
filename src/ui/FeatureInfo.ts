import type OlMap from 'ol/Map';
import type { LayerManager } from '../map/LayerManager';
import type { LayerStore } from '../map/LayerStore';
import { el } from './dom';
import { getLang, t } from './i18n';

const MAX_ROWS = 30;

/** Click a feature to display its attributes (values rendered as text only). */
export function attachFeatureInfo(map: OlMap, layers: LayerManager, store: LayerStore, box: HTMLElement): void {
  const hide = () => { box.hidden = true; };
  map.on('singleclick', (evt) => {
    let shown = false;
    map.forEachFeatureAtPixel(evt.pixel, (feature, olLayer) => {
      const id = layers.idOf(olLayer);
      if (!id) return false;
      const props = { ...feature.getProperties() };
      delete props.geometry;
      const rows = Object.entries(props).slice(0, MAX_ROWS)
        .map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v == null ? '—' : String(v))));
      const close = el('button', { type: 'button', class: 'icon-btn', title: t('info.close') }, '✕');
      close.addEventListener('click', hide);
      box.replaceChildren(
        el('div', { class: 'info-head' }, el('strong', {}, t('info.title')), close),
        el('p', { class: 'muted' }, `${t('info.layer')}: ${store.get(id)?.name[getLang()] ?? id}`),
        el('table', {}, ...rows),
      );
      box.hidden = false;
      shown = true;
      return true; // stop at the topmost feature
    }, { hitTolerance: 4 });
    if (!shown) hide();
  });
}
