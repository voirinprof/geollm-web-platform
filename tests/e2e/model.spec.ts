import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query = '') {
  await page.addInitScript(() => localStorage.setItem('geollm.lang', 'en'));
  await page.goto(`/${query}`);
  await expect(page.locator('body[data-ready="true"]')).toBeVisible({ timeout: 20_000 });
}

test.describe('model pipeline with the mock provider (no download)', () => {
  test('one click on an example: loads the model, interprets and executes', async ({ page }) => {
    await open(page, '?llm=mock');
    await expect(page.getByTestId('model-select')).toHaveValue('mock');
    await expect(page.getByTestId('auto-execute')).toBeChecked();
    await page.locator('.model-panel .chip', { hasText: 'Which parks are within 400 m of schools?' }).click();
    await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('self-test')).toHaveAttribute('data-result', 'passed');
    await expect(page.getByTestId('model-report-status')).toHaveAttribute('data-status', 'executed');
    await expect(page.getByTestId('model-report-result')).toContainText(/of 110 features of "parks"/);
    await expect(page.getByTestId('generation-metrics')).toContainText('Geoprocessing time');
    await expect(page.locator('[data-layer-id="parks_near_schools_400m"]')).toBeVisible();

    // Next click reuses the loaded model.
    await page.locator('.model-panel .chip', { hasText: 'Hide the buildings' }).click();
    await expect(page.getByTestId('model-report-status')).toHaveAttribute('data-status', 'executed');
    await expect(page.locator('[data-layer-id="buildings"] input[type="checkbox"]')).not.toBeChecked();
  });

  test('preview mode: validated, not executed, then manual execution', async ({ page }) => {
    await open(page, '?llm=mock');
    await page.getByTestId('auto-execute').uncheck();
    await page.getByTestId('model-load').click();
    await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', 'ready');

    await page.getByTestId('instruction-input').fill('Affiche les parcs à moins de 500 mètres des écoles');
    await page.getByTestId('generate-btn').click();
    await expect(page.getByTestId('model-report-status')).toHaveAttribute('data-status', 'validated');
    await expect(page.getByTestId('raw-output')).toContainText('"select_within_distance"');
    await expect(page.locator('.layer-row')).toHaveCount(3);

    await page.getByTestId('use-command').click();
    await expect(page.getByTestId('command-input')).toHaveValue(/select_within_distance/);
    await page.getByTestId('execute-btn').click();
    await expect(page.getByTestId('report-status')).toHaveAttribute('data-status', 'executed');
    await expect(page.locator('[data-layer-id="parks_near_schools_500m"]')).toBeVisible();
    // The preference is remembered.
    await page.reload();
    await expect(page.locator('body[data-ready="true"]')).toBeVisible();
    await expect(page.getByTestId('auto-execute')).not.toBeChecked();
  });

  test('hallucinated layer is rejected, unsupported request is reported', async ({ page }) => {
    await open(page, '?llm=mock');
    await page.getByTestId('model-load').click();
    await page.getByTestId('instruction-input').fill('Show the hospitals');
    await page.getByTestId('generate-btn').click();
    // Invalid commands are never executed, even in automatic mode.
    await expect(page.getByTestId('model-report-status')).toHaveAttribute('data-status', 'invalid');
    await expect(page.locator('.layer-row')).toHaveCount(3);
    await expect(page.getByTestId('model-report')).toContainText('Unknown layer "hospitals"');
    await expect(page.getByTestId('use-command')).toHaveCount(0);

    await page.getByTestId('instruction-input').fill('What is the weather tomorrow?');
    await page.getByTestId('generate-btn').click();
    await expect(page.getByTestId('model-outcome')).toHaveAttribute('data-outcome', 'unsupported');
  });

  test('model can be released', async ({ page }) => {
    await open(page, '?llm=mock');
    await page.getByTestId('model-load').click();
    await expect(page.getByTestId('generate-btn')).toBeEnabled();
    await page.getByTestId('model-dispose').click();
    await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', 'idle');
    await expect(page.getByTestId('generate-btn')).toBeDisabled();
  });
});

/**
 * Real model in the browser (downloads weights from Hugging Face). Opt-in:
 *   GEOLLM_REAL_MODEL=smollm2-135m GEOLLM_DEVICE=wasm npx playwright test model.spec
 */
const realModel = process.env.GEOLLM_REAL_MODEL;
const device = process.env.GEOLLM_DEVICE ?? 'wasm';
test.describe('real model in the browser', () => {
  test.skip(!realModel, 'set GEOLLM_REAL_MODEL to run');
  test.setTimeout(15 * 60_000);

  test(`${realModel} on ${device}: load, interpret, cancel, release`, async ({ page }) => {
    const logs: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
    await open(page, `?model=${realModel}${process.env.GEOLLM_DTYPE ? `&dtype=${process.env.GEOLLM_DTYPE}` : ''}`);
    await page.getByTestId('device-select').selectOption(device);
    await page.getByTestId('model-load').click();
    await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', /ready|error/, { timeout: 14 * 60_000 });
    const state = await page.getByTestId('model-state').textContent();
    expect(await page.getByTestId('model-state').getAttribute('data-state'), `${state}\n${logs.join('\n')}`).toBe('ready');
    console.log('LOAD', (await page.getByTestId('load-metrics').innerText()).replace(/\n/g, ' | '));
    console.log('SELF-TEST', await page.getByTestId('self-test').textContent());

    for (const instruction of ['Show the parks', 'Crée une zone tampon de 300 m autour des écoles']) {
      await page.getByTestId('instruction-input').fill(instruction);
      await page.getByTestId('generate-btn').click();
      await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', 'ready', { timeout: 5 * 60_000 });
      console.log('INSTRUCTION', instruction);
      console.log('  RAW', await page.getByTestId('raw-output').textContent());
      console.log('  GEN', (await page.getByTestId('generation-metrics').innerText()).replace(/\n/g, ' | '));
      console.log('  STATUS', await page.getByTestId('model-report').innerText().then((t) => t.split('\n')[0]));
      await expect(page.getByTestId('raw-output')).toContainText('"operation"');
    }

    // Cancellation: stop right after the start.
    await page.getByTestId('instruction-input').fill('Sélectionne les bâtiments à moins de 100 m des parcs');
    await page.getByTestId('generate-btn').click();
    await page.getByTestId('stop-btn').click();
    // Cancellation acts between tokens: the prompt-processing step itself (one forward
    // pass) cannot be interrupted, which is slow on a software WebGPU adapter.
    await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', 'ready', { timeout: device === 'webgpu' ? 5 * 60_000 : 60_000 });
    const cancel = await page.getByTestId('generation-metrics').innerText();
    console.log('CANCEL', cancel.replace(/\n/g, ' | '));
    expect(cancel).toMatch(/Stop reason\s+aborted/);
    expect(Number(/Generated tokens\s+(\d+)/.exec(cancel)?.[1])).toBeLessThan(8);

    await page.getByTestId('model-dispose').click();
    await expect(page.getByTestId('model-state')).toHaveAttribute('data-state', 'idle');
  });
});
