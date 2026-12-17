import OlMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import { defaults as defaultControls, MousePosition, ScaleLine } from 'ol/control';
import { createStringXY } from 'ol/coordinate';
import type { BBox } from '../types/geo';
import type { MapController, MapViewState } from '../tools/types';
import { INITIAL_VIEW } from '../config';
import { bboxToView, DATA_PROJECTION, lonLatToView, VIEW_PROJECTION, viewExtentToBBox, viewToLonLat } from './projection';

/** Owns the OpenLayers map and implements the renderer-agnostic MapController. */
export class MapManager implements MapController {
  readonly map: OlMap;

  constructor(target: HTMLElement, coordsTarget: HTMLElement) {
    this.map = new OlMap({
      target,
      layers: [new TileLayer({ source: new OSM(), properties: { id: '__basemap' } })],
      view: new View({
        projection: VIEW_PROJECTION,
        center: lonLatToView(INITIAL_VIEW.center),
        zoom: INITIAL_VIEW.zoom,
      }),
      controls: defaultControls().extend([
        new ScaleLine({ units: 'metric' }),
        new MousePosition({
          coordinateFormat: createStringXY(5),
          projection: DATA_PROJECTION,
          target: coordsTarget,
          placeholder: '—',
        }),
      ]),
    });
  }

  fitExtent(extent: BBox): void {
    this.map.getView().fit(bboxToView(extent), { padding: [40, 40, 40, 40], maxZoom: 18, duration: 400 });
  }

  getViewState(): MapViewState {
    const view = this.map.getView();
    const size = this.map.getSize() ?? [800, 600];
    return {
      center: viewToLonLat(view.getCenter() as [number, number]),
      zoom: view.getZoom() ?? INITIAL_VIEW.zoom,
      extent: viewExtentToBBox(view.calculateExtent(size) as BBox),
      projection: VIEW_PROJECTION,
    };
  }
}
