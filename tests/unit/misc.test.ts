import { describe, expect, it } from 'vitest';
import { analyzeCollection, sanitizeFeatureCollection } from '../../src/data/GeoJsonLoader';
import { LayerResolver, normalizeLabel } from '../../src/map/LayerResolver';
import { LayerStore } from '../../src/map/LayerStore';
import { MapContextBuilder } from '../../src/map/MapContextBuilder';
import { bboxToView, lonLatToView, viewExtentToBBox, viewToLonLat } from '../../src/map/projection';
import { COMMAND_EXAMPLES } from '../../src/ui/examples';
import { missingTranslations, t } from '../../src/ui/i18n';
import { CommandValidator } from '../../src/commands/CommandValidator';
import { createDefaultRegistry } from '../../src/tools';
import { demoStore, FakeMap, fc, layer, ORIGIN, pt } from './helpers';

describe('projection (EPSG:4326 ↔ EPSG:3857)', () => {
  it('matches the spherical Mercator formulas', () => {
    const R = 6378137;
    const [x, y] = lonLatToView(ORIGIN);
    expect(x).toBeCloseTo((R * ORIGIN[0] * Math.PI) / 180, 3);
    expect(y).toBeCloseTo(R * Math.log(Math.tan(Math.PI / 4 + (ORIGIN[1] * Math.PI) / 360)), 3);
  });

  it('round-trips points and extents', () => {
    const back = viewToLonLat(lonLatToView(ORIGIN));
    expect(back[0]).toBeCloseTo(ORIGIN[0], 9);
    expect(back[1]).toBeCloseTo(ORIGIN[1], 9);
    const b = viewExtentToBBox(bboxToView([-71.95, 45.38, -71.85, 45.43]));
    expect(b.map((v) => +v.toFixed(9))).toEqual([-71.95, 45.38, -71.85, 45.43]);
  });

  it('documents that Web Mercator units are not ground meters', () => {
    // 1 km east at Sherbrooke spans ~1.42 km in EPSG:3857 units (1/cos(45.4°)).
    const a = lonLatToView([-71.9, 45.4]);
    const b = lonLatToView([-71.9 + 1000 / (111320 * Math.cos((45.4 * Math.PI) / 180)), 45.4]);
    expect((b[0] - a[0]) / 1000).toBeCloseTo(1 / Math.cos((45.4 * Math.PI) / 180), 2);
  });
});

describe('LayerResolver', () => {
  it('normalizes accents, case and spacing', () => {
    expect(normalizeLabel('  Établissements   Scolaires ')).toBe('etablissements scolaires');
  });

  it('resolves only exact ids, names or aliases', () => {
    const r = new LayerResolver(demoStore());
    expect(r.resolve('schools')).toEqual({ status: 'found', id: 'schools', via: 'id' });
    expect(r.resolve('Bâtiments')).toEqual({ status: 'found', id: 'buildings', via: 'alias' });
    expect(r.resolve('maisons')).toEqual({ status: 'not_found' });
    expect(r.resolve('')).toEqual({ status: 'not_found' });
  });
});

describe('LayerStore', () => {
  it('protects base layers from replacement, replaces result layers', () => {
    const s = new LayerStore();
    s.add(layer('a', fc([pt(ORIGIN)])));
    expect(() => s.add(layer('a', fc([])))).toThrow(/already exists/);
    s.add(layer('r', fc([pt(ORIGIN)]), { kind: 'result' }));
    s.add(layer('r', fc([]), { kind: 'result' }));
    expect(s.get('r')!.data.features).toHaveLength(0);
    expect(() => s.add(layer('Bad id', fc([])))).toThrow(/Invalid layer id/);
  });

  it('clamps opacity and emits events', () => {
    const s = new LayerStore();
    const events: string[] = [];
    s.subscribe((e) => events.push(e.type));
    s.add(layer('a', fc([pt(ORIGIN)])));
    expect(s.update('a', { opacity: 3 }).opacity).toBe(1);
    s.remove('a');
    expect(events).toEqual(['added', 'updated', 'removed']);
  });
});

describe('MapContextBuilder', () => {
  it('builds compact metadata without geometries or values', () => {
    const store = demoStore();
    store.get('parks')!.name.fr = 'P'.repeat(500);
    const ctx = new MapContextBuilder(store, new FakeMap()).build('fr');
    expect(ctx.map).toEqual({ zoom: 14, center: [-71.8929, 45.4042], projection: 'EPSG:3857' });
    expect(ctx.layers.map((l) => l.id)).toEqual(['schools', 'parks', 'buildings']);
    expect(ctx.layers[0]).toMatchObject({ name: 'Écoles', geometry: 'Point', feature_count: 2, attributes: ['name'] });
    expect(ctx.layers[1]!.name).toHaveLength(64);
    const json = JSON.stringify(ctx);
    expect(json).not.toMatch(/coordinates|Feature/);
    expect(json).not.toContain('"A"'); // attribute values are not included
  });
});

describe('GeoJsonLoader', () => {
  it('drops invalid features and reports missing values', () => {
    const clean = sanitizeFeatureCollection({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'ok' }, geometry: { type: 'Point', coordinates: [-71.9, 45.4] } },
        { type: 'Feature', properties: { name: null }, geometry: { type: 'Point', coordinates: [-71.9, 45.5] } },
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [500, 45] } },
        { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1]]] } },
        { type: 'Feature', properties: {}, geometry: null },
      ],
    });
    const rep = analyzeCollection(clean);
    expect(rep).toMatchObject({ featureCount: 2, geometryType: 'Point', missingValues: { name: 1 }, invalidGeometries: 0 });
    expect(() => sanitizeFeatureCollection({ type: 'Feature' })).toThrow(/FeatureCollection/);
  });
});

describe('i18n', () => {
  it('has the same keys in French and English', () => {
    expect(missingTranslations()).toEqual({ en: [], fr: [] });
  });

  it('interpolates parameters', () => {
    expect(t('result.count_features', { layer: 'schools', count: 3 }, 'fr')).toBe('La couche « schools » contient 3 entités.');
  });
});

describe('UI command examples', () => {
  it('valid examples validate, invalid examples are rejected', () => {
    const v = new CommandValidator(createDefaultRegistry(), demoStore());
    for (const ex of COMMAND_EXAMPLES) {
      expect(v.validate(ex.command).ok, ex.label.en).toBe(!ex.invalid);
    }
  });
});
