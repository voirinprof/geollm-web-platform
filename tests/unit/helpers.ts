import { destination, point } from '@turf/turf';
import { collectAttributes, inferGeometryType } from '../../src/geo/geometry';
import { LayerStore } from '../../src/map/LayerStore';
import type { MapController, MapViewState } from '../../src/tools/types';
import type { BBox, GeoFeature, GeoFeatureCollection, LayerRecord } from '../../src/types/geo';

/** Sherbrooke city hall area, lon/lat. */
export const ORIGIN: [number, number] = [-71.8929, 45.4042];

export function fc(features: GeoFeature[]): GeoFeatureCollection {
  return { type: 'FeatureCollection', features };
}

export function pt(coords: [number, number], props: Record<string, unknown> = {}): GeoFeature {
  return point(coords, props) as GeoFeature;
}

/** Point at an exact geodesic distance (meters) and bearing from ORIGIN. */
export function at(meters: number, bearing = 90, props: Record<string, unknown> = {}): GeoFeature {
  const p = destination(ORIGIN, meters, bearing, { units: 'meters' });
  return pt(p.geometry.coordinates as [number, number], props);
}

/** Axis-aligned square polygon (approx. `size` meters wide) whose west edge is `offset` meters east of ORIGIN. */
export function squareEastOf(offset: number, size = 50, props: Record<string, unknown> = {}): GeoFeature {
  const w = destination(ORIGIN, offset, 90, { units: 'meters' }).geometry.coordinates;
  const e = destination(ORIGIN, offset + size, 90, { units: 'meters' }).geometry.coordinates;
  const n = destination(ORIGIN, size / 2, 0, { units: 'meters' }).geometry.coordinates[1]!;
  const s = destination(ORIGIN, size / 2, 180, { units: 'meters' }).geometry.coordinates[1]!;
  return {
    type: 'Feature',
    properties: props,
    geometry: { type: 'Polygon', coordinates: [[[w[0]!, s], [e[0]!, s], [e[0]!, n], [w[0]!, n], [w[0]!, s]]] },
  };
}

export function layer(id: string, data: GeoFeatureCollection, extra: Partial<LayerRecord> = {}): LayerRecord {
  return {
    id,
    name: { en: id, fr: id },
    aliases: [],
    kind: 'base',
    geometryType: inferGeometryType(data),
    attributes: collectAttributes(data),
    data,
    visible: true,
    opacity: 1,
    style: { color: '#123456' },
    ...extra,
  };
}

export class FakeMap implements MapController {
  fitted: BBox[] = [];
  fitExtent(extent: BBox): void {
    this.fitted.push(extent);
  }
  getViewState(): MapViewState {
    return { center: ORIGIN, zoom: 14, extent: [-71.95, 45.38, -71.85, 45.43], projection: 'EPSG:3857' };
  }
}

/** A store with schools (points), parks (polygons) and buildings (polygons). */
export function demoStore(): LayerStore {
  const store = new LayerStore();
  store.add(layer('schools', fc([pt(ORIGIN, { name: 'A' }), at(1000, 0, { name: 'B' })]), {
    name: { en: 'Schools', fr: 'Écoles' },
    aliases: ['école', 'écoles', 'établissements scolaires'],
  }));
  store.add(layer('parks', fc([squareEastOf(300, 100, { name: 'near' }), squareEastOf(2000, 100, { name: 'far' })]), {
    name: { en: 'Parks', fr: 'Parcs' },
    aliases: ['parc', 'parcs', 'espaces verts'],
  }));
  store.add(layer('buildings', fc([squareEastOf(10, 20, { area_m2: 400 }), squareEastOf(5000, 20, { area_m2: 400 })]), {
    name: { en: 'Buildings', fr: 'Bâtiments' },
    aliases: ['bâtiment', 'bâtiments'],
  }));
  return store;
}
