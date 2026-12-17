import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDefaultRegistry } from '../../src/tools';
import { ToolRegistry } from '../../src/tools/ToolRegistry';
import { defineTool } from '../../src/tools/types';

const dummy = (id: string, extra = {}) =>
  defineTool({
    id,
    category: 'map',
    description: { en: 'd', fr: 'd' },
    parameters: z.strictObject({ layer: z.string() }),
    layerParameters: { layer: 'any' },
    resultType: 'map_state',
    examples: [],
    execute: () => ({ summary: { key: 'x' } }),
    ...extra,
  });

describe('ToolRegistry', () => {
  it('registers the six Phase 1 tools', () => {
    expect(createDefaultRegistry().ids()).toEqual([
      'show_layer', 'hide_layer', 'zoom_to_layer', 'count_features', 'buffer', 'select_within_distance',
    ]);
  });

  it('rejects duplicate and malformed ids', () => {
    const r = new ToolRegistry().register(dummy('show_layer'));
    expect(() => r.register(dummy('show_layer'))).toThrow(/already registered/);
    expect(() => r.register(dummy('Bad-Id'))).toThrow(/Invalid tool id/);
  });

  it('rejects layer parameters that are not in the schema', () => {
    expect(() => new ToolRegistry().register(dummy('t1', { layerParameters: { nope: 'any' } }))).toThrow(/unknown parameter/);
  });

  it('every tool has bilingual description, examples and a runnable example command', () => {
    for (const tool of createDefaultRegistry().list()) {
      expect(tool.description.en.length).toBeGreaterThan(5);
      expect(tool.description.fr.length).toBeGreaterThan(5);
      expect(tool.examples.length).toBeGreaterThan(0);
      for (const ex of tool.examples) {
        expect(ex.command.operation).toBe(tool.id);
        expect(tool.parameters.safeParse(ex.command.parameters).success).toBe(true);
      }
    }
  });

  it('generates a model-facing catalogue with strict JSON schemas', () => {
    const desc = createDefaultRegistry().describeForModel('fr');
    const buffer = desc.find((d) => d.operation === 'buffer')!;
    expect(buffer.description).toMatch(/tampon/);
    const schema = buffer.parameters as { required: string[]; additionalProperties: boolean; properties: Record<string, { enum?: string[] }> };
    expect(schema.required).toEqual(expect.arrayContaining(['layer', 'distance']));
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.unit!.enum).toEqual(['meters', 'kilometers']);
    expect(JSON.stringify(desc)).not.toMatch(/function|=>/);
  });
});
