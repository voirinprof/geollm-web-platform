import { area, booleanIntersects, buffer as turfBuffer, distance } from '@turf/turf';
import type { Point } from 'geojson';
import { describe, expect, it } from 'vitest';
import { exactDistanceMeters, WithinDistanceMatcher } from '../../src/geo/distance';
import { expandBBoxMeters, inferGeometryType } from '../../src/geo/geometry';
import { toMeters } from '../../src/geo/units';
import { createDefaultRegistry } from '../../src/tools';
import { at, demoStore, FakeMap, fc, ORIGIN, pt, squareEastOf } from './helpers';

describe('units', () => {
  it('converts to meters', () => {
    expect(toMeters(500, 'meters')).toBe(500);
    expect(toMeters(0.25, 'kilometers')).toBe(250);
  });

  it('normalizes unambiguous unit spellings and rejects others', async () => {
    const { DistanceUnitSchema } = await import('../../src/geo/units');
    for (const [input, out] of [['km', 'kilometers'], [' Mètres ', 'meters'], ['m', 'meters'], ['kilomètres', 'kilometers']]) {
      expect(DistanceUnitSchema.parse(input)).toBe(out);
    }
    for (const bad of ['degrees', 'deg', 'miles', 'mi', '', 5]) expect(DistanceUnitSchema.safeParse(bad).success).toBe(false);
  });
});

describe('exactDistanceMeters', () => {
  it('is geodesic for point/point', () => {
    expect(exactDistanceMeters(pt(ORIGIN).geometry, at(500).geometry)).toBeCloseTo(500, 3);
  });

  it('handles point/polygon in both orders, 0 inside', () => {
    const sq = squareEastOf(300, 100).geometry;
    expect(exactDistanceMeters(pt(ORIGIN).geometry, sq)).toBeCloseTo(300, -1);
    expect(exactDistanceMeters(sq, pt(ORIGIN).geometry)).toBeCloseTo(300, -1);
    expect(exactDistanceMeters(at(350).geometry, sq)).toBe(0);
  });

  it('returns null for polygon/polygon (handled by the buffer fallback)', () => {
    expect(exactDistanceMeters(squareEastOf(0).geometry, squareEastOf(100).geometry)).toBeNull();
  });
});

describe('WithinDistanceMatcher', () => {
  it('separates points at 499 m and 501 m exactly', () => {
    const m = new WithinDistanceMatcher([pt(ORIGIN)], 500);
    expect(m.matches(at(499))).toBe(true);
    expect(m.matches(at(501))).toBe(false);
    expect(m.matches(at(499, 0))).toBe(true); // north: different degree scale
    expect(m.matches(at(501, 0))).toBe(false);
  });

  it('measures to the polygon edge, not its centroid', () => {
    const m = new WithinDistanceMatcher([pt(ORIGIN)], 310);
    expect(m.matches(squareEastOf(300, 1000))).toBe(true);
    expect(new WithinDistanceMatcher([pt(ORIGIN)], 290).matches(squareEastOf(300, 1000))).toBe(false);
  });

  it('uses a buffer for polygon/polygon within ~0.5 %', () => {
    const ref = [squareEastOf(0, 50)]; // spans 0..50 m
    expect(new WithinDistanceMatcher(ref, 100).matches(squareEastOf(140, 20))).toBe(true); // gap 90 m
    expect(new WithinDistanceMatcher(ref, 100).matches(squareEastOf(160, 20))).toBe(false); // gap 110 m
  });

  it('bbox pre-filter is conservative', () => {
    const b = expandBBoxMeters([ORIGIN[0], ORIGIN[1], ORIGIN[0], ORIGIN[1]], 1000);
    const east = (at(999, 90).geometry as Point).coordinates;
    const north = (at(999, 0).geometry as Point).coordinates;
    expect(b[2]).toBeGreaterThan(east[0]!);
    expect(b[3]).toBeGreaterThan(north[1]!);
  });
});

describe('spatial tools', () => {
  const run = async (operation: string, parameters: Record<string, unknown>) => {
    const store = demoStore();
    const map = new FakeMap();
    const registry = createDefaultRegistry();
    const tool = registry.get(operation)!;
    const params = tool.parameters.parse(parameters) as Record<string, unknown>;
    if (tool.outputLayerParameter && !params[tool.outputLayerParameter]) {
      params[tool.outputLayerParameter] = tool.defaultOutputLayer!(params as never);
    }
    const result = await tool.execute(params, { store, map });
    return { store, map, result };
  };

  it('buffer creates one polygon per feature with area ≈ πr²', async () => {
    const { store, result } = await run('buffer', { layer: 'schools', distance: 200 });
    const out = store.get('schools_buffer_200m')!;
    expect(out.kind).toBe('result');
    expect(out.geometryType).toBe('Polygon');
    expect(out.data.features).toHaveLength(2);
    expect(result.values).toEqual({ count: 2, distance_m: 200 });
    const a = area(out.data.features[0]!);
    expect(Math.abs(a - Math.PI * 200 ** 2) / (Math.PI * 200 ** 2)).toBeLessThan(0.01);
    expect(out.data.features[0]!.properties).toMatchObject({ name: 'A', buffer_m: 200 });
  });

  it('buffer accepts kilometers', async () => {
    const { store } = await run('buffer', { layer: 'schools', distance: 0.2, unit: 'kilometers' });
    expect(store.has('schools_buffer_200m')).toBe(true);
  });

  it('select_within_distance selects the right features and leaves sources untouched', async () => {
    const { store, result } = await run('select_within_distance', {
      source_layer: 'parks', reference_layer: 'schools', distance: 500,
    });
    const out = store.get('parks_near_schools_500m')!;
    expect(out.data.features.map((f) => f.properties.name)).toEqual(['near']);
    expect(result.values).toMatchObject({ count: 1, total: 2 });
    expect(store.get('parks')!.data.features).toHaveLength(2);
  });

  it('zoom_to_layer fits the layer extent', async () => {
    const { map } = await run('zoom_to_layer', { layer: 'schools' });
    expect(map.fitted).toHaveLength(1);
    const [minX, minY, maxX, maxY] = map.fitted[0]!;
    expect(minX).toBeCloseTo(ORIGIN[0], 6);
    expect(maxX).toBeCloseTo(ORIGIN[0], 6);
    expect(minY).toBeCloseTo(ORIGIN[1], 6);
    expect(maxY).toBeGreaterThan(ORIGIN[1]);
  });

  it('count_features / show / hide', async () => {
    expect((await run('count_features', { layer: 'buildings' })).result.values).toEqual({ count: 2 });
    expect((await run('hide_layer', { layer: 'parks' })).store.get('parks')!.visible).toBe(false);
  });

  it('inferGeometryType maps Multi* to the base family', () => {
    expect(inferGeometryType(fc([{ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: [ORIGIN] } }, pt(ORIGIN)]))).toBe('Point');
  });
});

describe('real Sherbrooke data (public/data)', async () => {
  const { readFileSync } = await import('node:fs');
  const load = (n: string) => JSON.parse(readFileSync(new URL(`../../public/data/${n}.geojson`, import.meta.url), 'utf8'));

  it('exact point/polygon selection agrees with an independent buffer-based method', { timeout: 60_000 }, () => {
    const schools = load('schools');
    const parks = load('parks');
    const exact = parks.features.filter((p: never) => new WithinDistanceMatcher(schools.features, 500).matches(p)).length;
    const viaBuffer = (d: number) => {
      const bufs = schools.features.map((s: never) => turfBuffer(s, d, { units: 'meters', steps: 64 }));
      return parks.features.filter((p: never) => bufs.some((b: never) => booleanIntersects(p, b))).length;
    };
    expect(exact).toBeGreaterThan(0);
    expect(exact).toBeGreaterThanOrEqual(viaBuffer(495));
    expect(exact).toBeLessThanOrEqual(viaBuffer(505));
  });

  it('school coordinates are lon/lat inside the Sherbrooke area', () => {
    for (const f of load('schools').features) {
      const [lon, lat] = f.geometry.coordinates;
      expect(lon).toBeGreaterThan(-72.1);
      expect(lon).toBeLessThan(-71.7);
      expect(lat).toBeGreaterThan(45.3);
      expect(lat).toBeLessThan(45.5);
    }
    // sanity: ~111 km per degree of latitude, never degrees-as-meters
    expect(distance([-71.9, 45.4], [-71.9, 45.41], { units: 'meters' })).toBeCloseTo(1112, -1);
  });
});
