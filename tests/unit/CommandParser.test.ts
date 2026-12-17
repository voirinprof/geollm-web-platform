import { describe, expect, it } from 'vitest';
import { extractJsonObject, parseCommandText, repairJson } from '../../src/commands/CommandParser';
import { LIMITS } from '../../src/config';

describe('CommandParser', () => {
  it('parses a plain JSON command', () => {
    const r = parseCommandText('{"operation":"show_layer","parameters":{"layer":"schools"}}');
    expect(r).toMatchObject({ ok: true, extracted: false, repaired: false, value: { operation: 'show_layer' } });
  });

  it('extracts JSON from code fences and surrounding prose', () => {
    const r = parseCommandText('Sure! Here it is:\n```json\n{"operation":"hide_layer","parameters":{"layer":"parks"}}\n```\nDone.');
    expect(r).toMatchObject({ ok: true, extracted: true, value: { parameters: { layer: 'parks' } } });
  });

  it('ignores braces inside string literals', () => {
    expect(extractJsonObject('x {"a":"}{\\"","b":{"c":1}} tail')!.json).toBe('{"a":"}{\\"","b":{"c":1}}');
  });

  it('repairs trailing commas and typographic quotes (one attempt)', () => {
    const r = parseCommandText('{"operation":"show_layer","parameters":{"layer":"schools",},}');
    expect(r).toMatchObject({ ok: true, repaired: true });
    expect(repairJson('{“a”: 1}')).toBe('{"a": 1}');
  });

  it('closes a truncated object', () => {
    const r = parseCommandText('{"operation":"count_features","parameters":{"layer":"parks"');
    expect(r).toMatchObject({ ok: true, repaired: true, value: { parameters: { layer: 'parks' } } });
  });

  it('reports missing, invalid, oversized and deeply nested input', () => {
    expect(parseCommandText('   ')).toMatchObject({ ok: false, code: 'empty' });
    expect(parseCommandText('show the schools')).toMatchObject({ ok: false, code: 'no_json' });
    expect(parseCommandText('{"operation": show_layer}')).toMatchObject({ ok: false, code: 'invalid_json' });
    expect(parseCommandText('{"a":"' + 'x'.repeat(LIMITS.maxCommandChars) + '"}')).toMatchObject({ ok: false, code: 'too_long' });
    const deep = '{"a":'.repeat(12) + '1' + '}'.repeat(12);
    expect(parseCommandText(deep)).toMatchObject({ ok: false, code: 'too_deep' });
  });

  it('never evaluates input as code', () => {
    (globalThis as Record<string, unknown>).__pwned = false;
    const r = parseCommandText('{"operation":"show_layer","parameters":{"layer":"(globalThis.__pwned=true)"}}');
    expect(r.ok).toBe(true);
    expect((globalThis as Record<string, unknown>).__pwned).toBe(false);
  });
});
