import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * Evaluates a real model on the Phase 2 corpus inside Chromium (WASM by default).
 * Opt-in (downloads weights):
 *   GEOLLM_EVAL_MODEL=qwen2.5-0.5b GEOLLM_DTYPE=q8 npx playwright test browser-eval --project=chromium
 */
const model = process.env.GEOLLM_EVAL_MODEL;
const dtype = process.env.GEOLLM_DTYPE ?? '';
const device = process.env.GEOLLM_DEVICE ?? 'wasm';

test.skip(!model, 'set GEOLLM_EVAL_MODEL to run');
test.setTimeout(40 * 60_000);

test(`browser corpus evaluation: ${model} ${device} ${dtype}`, async ({ page }) => {
  const corpus = JSON.parse(readFileSync(new URL('../../datasets/eval/phase2_corpus.json', import.meta.url), 'utf8'));
  await page.addInitScript(() => localStorage.setItem('geollm.lang', 'en'));
  await page.goto(`/?model=${model}${dtype ? `&dtype=${dtype}` : ''}`);
  await expect(page.locator('body[data-ready="true"]')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('device-select').selectOption(device);
  await page.getByTestId('model-load').click();
  await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', /ready|error/, { timeout: 20 * 60_000 });
  expect(await page.getByTestId('model-state').getAttribute('data-state')).toBe('ready');
  const out = await page.evaluate(async (items) => (window as any).geollm.runCorpus(items), corpus.items);
  const s = out.summary;
  console.log(JSON.stringify({ load: out.load, summary: s }, null, 1));
  for (const r of out.results) console.log(`${r.exactMatch ? '✓' : r.schemaValid ? '≠' : '✗'} ${r.instruction} → ${r.raw.replace(/\s+/g, ' ').slice(0, 120)}`);
  const date = new Date().toISOString().slice(0, 10);
  const dir = new URL('../../docs/benchmarks/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(`${date}-browser-${device}-${model}-${out.load.dtype}.json`, dir),
    JSON.stringify({ date, runtime: `chromium ${device} (crossOriginIsolated)`, ...out }, null, 1));
});
