import { describe, expect, it } from 'vitest';
import { CommandValidator } from '../../src/commands/CommandValidator';
import { createDefaultRegistry } from '../../src/tools';
import { demoStore, fc, layer, pt, squareEastOf, ORIGIN } from './helpers';

const setup = () => {
  const store = demoStore();
  return { store, v: new CommandValidator(createDefaultRegistry(), store) };
};
const keys = (o: { issues: { key: string }[] }) => o.issues.map((i) => i.key);

describe('CommandValidator', () => {
  it('accepts a valid command and applies defaults', () => {
    const { v } = setup();
    const r = v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: 200 } });
    expect(r.ok).toBe(true);
    expect(r.command).toEqual({
      operation: 'buffer',
      parameters: { layer: 'schools', distance: 200, unit: 'meters', output_layer: 'schools_buffer_200m' },
    });
    expect(r.notes.map((n) => n.key)).toContain('note.default_output');
  });

  it('restricts layers to the allowed set (layers mentioned in the instruction)', () => {
    const { v } = setup();
    const cmd = { operation: 'select_within_distance', parameters: { source_layer: 'parks', reference_layer: 'écoles', distance: 400 } };
    expect(v.validate(cmd, { allowedLayers: ['parks', 'schools'] }).ok).toBe(true);
    const r = v.validate(cmd, { allowedLayers: ['parks'] });
    expect(keys(r)).toEqual(['issue.layer_not_requested']);
    expect(r.issues[0]!.params).toMatchObject({ layer: 'schools', allowed: 'parks' });
    expect(keys(v.validate({ operation: 'show_layer', parameters: { layer: 'schools' } }, { allowedLayers: [] }))).toEqual(['issue.layer_not_requested']);
    expect(v.validate({ operation: 'show_layer', parameters: { layer: 'hospitals' } }, { allowedLayers: [] }).issues[0]!.params).toMatchObject({ available: '-' });
  });

  it('reports missing required parameters when "parameters" is omitted', () => {
    const { v } = setup();
    const r = v.validate({ operation: 'show_layer' });
    expect(r.ok).toBe(false);
    expect(r.issues[0]).toMatchObject({ stage: 'parameters', path: 'parameters.layer' });
  });

  it('rejects non-object input and unexpected top-level keys', () => {
    const { v } = setup();
    expect(v.validate('show_layer').issues[0]!.stage).toBe('envelope');
    expect(v.validate([1, 2]).ok).toBe(false);
    const r = v.validate({ operation: 'show_layer', parameters: { layer: 'parks' }, code: 'alert(1)' });
    expect(r).toMatchObject({ ok: false });
    expect(r.issues[0]!.stage).toBe('envelope');
  });

  it('rejects operations absent from the registry', () => {
    const { v } = setup();
    const r = v.validate({ operation: 'eval', parameters: {} });
    expect(keys(r)).toEqual(['issue.unknown_operation']);
  });

  it('rejects unexpected parameters (strict schemas)', () => {
    const { v } = setup();
    const r = v.validate({ operation: 'show_layer', parameters: { layer: 'parks', script: 'x' } });
    expect(r.ok).toBe(false);
    expect(r.issues[0]!.stage).toBe('parameters');
  });

  it('rejects degrees, negative and oversized distances', () => {
    const { v } = setup();
    expect(v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: 0.01, unit: 'degrees' } }).ok).toBe(false);
    expect(v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: -5 } }).ok).toBe(false);
    expect(v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: '500' } }).ok).toBe(false);
    const big = v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: 51, unit: 'kilometers' } });
    expect(big.ok).toBe(false);
    expect(big.issues[0]!.path).toBe('parameters.distance');
    expect(v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: 50, unit: 'kilometers' } }).ok).toBe(true);
  });

  it('rejects unknown layers and lists the available ones', () => {
    const { v } = setup();
    const r = v.validate({ operation: 'show_layer', parameters: { layer: 'hospitals' } });
    expect(r.issues[0]).toMatchObject({ key: 'issue.unknown_layer', params: { available: 'schools, parks, buildings' } });
  });

  it('resolves declared multilingual aliases exactly, case- and accent-insensitively', () => {
    const { v } = setup();
    for (const alias of ['écoles', 'Écoles', 'ECOLES', 'établissements scolaires', 'Schools']) {
      const r = v.validate({ operation: 'count_features', parameters: { layer: alias } });
      expect(r.ok, alias).toBe(true);
      expect(r.command!.parameters.layer).toBe('schools');
    }
    // No fuzzy / semantic matching: undeclared words are rejected.
    for (const word of ['maisons', 'ecol', 'school buildings', 'green']) {
      expect(v.validate({ operation: 'count_features', parameters: { layer: word } }).ok, word).toBe(false);
    }
  });

  it('reports aliases shared by several layers as ambiguous', () => {
    const { store, v } = setup();
    store.add(layer('green_spaces', fc([squareEastOf(0)]), { aliases: ['espaces verts'] }));
    const r = v.validate({ operation: 'show_layer', parameters: { layer: 'espaces verts' } });
    expect(keys(r)).toEqual(['issue.ambiguous_layer']);
  });

  it('checks geometry compatibility', () => {
    const { store, v } = setup();
    store.add(layer('mixed', fc([pt(ORIGIN), squareEastOf(10)])));
    store.add(layer('empty', fc([])));
    const mixed = v.validate({ operation: 'buffer', parameters: { layer: 'mixed', distance: 10 } });
    expect(keys(mixed)).toEqual(['issue.incompatible_geometry']);
    const empty = v.validate({ operation: 'buffer', parameters: { layer: 'empty', distance: 10 } });
    expect(keys(empty)).toEqual(['issue.empty_layer']);
    // 'any' accepts all geometry types
    expect(v.validate({ operation: 'show_layer', parameters: { layer: 'mixed' } }).ok).toBe(true);
  });

  it('refuses to overwrite base or input layers, and notes result replacement', () => {
    const { v, store } = setup();
    expect(keys(v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: 1, output_layer: 'parks' } })))
      .toEqual(['issue.output_conflict']);
    expect(v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: 1, output_layer: 'Bad Name' } }).ok).toBe(false);
    store.add(layer('tmp', fc([pt(ORIGIN)]), { kind: 'result' }));
    expect(keys(v.validate({ operation: 'buffer', parameters: { layer: 'tmp', distance: 1, output_layer: 'tmp' } })))
      .toEqual(['issue.output_conflict']);
    const r = v.validate({ operation: 'buffer', parameters: { layer: 'schools', distance: 1, output_layer: 'tmp' } });
    expect(r.ok).toBe(true);
    expect(r.notes.map((n) => n.key)).toContain('note.output_replaced');
  });

  it('does not mutate state', () => {
    const { v, store } = setup();
    const before = JSON.stringify(store.list());
    v.validate({ operation: 'buffer', parameters: { layer: 'écoles', distance: 100 } });
    expect(JSON.stringify(store.list())).toBe(before);
  });
});
