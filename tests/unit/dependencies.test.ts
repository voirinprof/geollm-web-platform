import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = (p: string) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));

describe('dependencies', () => {
  it('pins onnxruntime-web to the exact version Transformers.js was built against', () => {
    // The ORT JS glue bundled in Transformers.js and the self-hosted .wasm must match exactly.
    const expected = pkg('node_modules/@huggingface/transformers/package.json').dependencies['onnxruntime-web'];
    expect(pkg('package.json').dependencies['onnxruntime-web']).toBe(expected);
    expect(pkg('node_modules/onnxruntime-web/package.json').version).toBe(expected);
  });
});
