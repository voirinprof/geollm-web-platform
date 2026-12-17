import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page) {
  await page.addInitScript(() => localStorage.setItem('geollm.lang', 'en'));
  await page.goto('/');
  await expect(page.locator('body[data-ready="true"]')).toBeVisible({ timeout: 20_000 });
}

async function runCommand(page: Page, command: object, button: 'execute-btn' | 'validate-btn' = 'execute-btn') {
  await page.getByTestId('command-input').fill(JSON.stringify(command));
  await page.getByTestId(button).click();
  return page.getByTestId('report-status');
}

test('loads the three Sherbrooke demo layers', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  const rows = page.locator('.layer-row');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('[data-layer-id="schools"]')).toContainText('63');
  await expect(page.locator('[data-layer-id="parks"]')).toContainText('110');
  await expect(page.locator('[data-layer-id="buildings"]')).toContainText('2642');
  await expect(page.locator('.ol-scale-line')).toBeVisible();
  expect(errors).toEqual([]);
});

test('executes a spatial selection and adds a result layer', async ({ page }) => {
  await ready(page);
  const status = await runCommand(page, {
    operation: 'select_within_distance',
    parameters: { source_layer: 'parks', reference_layer: 'schools', distance: 500, unit: 'meters' },
  });
  await expect(status).toHaveAttribute('data-status', 'executed');
  await expect(page.getByTestId('report-result')).toContainText(/\d+ of 110 features of "parks"/);
  await expect(page.locator('[data-layer-id="parks_near_schools_500m"]')).toBeVisible();
});

test('preview (validate) does not execute', async ({ page }) => {
  await ready(page);
  const status = await runCommand(page, { operation: 'buffer', parameters: { layer: 'écoles', distance: 200 } }, 'validate-btn');
  await expect(status).toHaveAttribute('data-status', 'validated');
  await expect(page.getByTestId('report')).toContainText('Alias "écoles" resolved to layer "schools"');
  await expect(page.locator('.layer-row')).toHaveCount(3);
});

test('rejects invalid commands without side effects', async ({ page }) => {
  await ready(page);
  for (const cmd of [
    { operation: 'delete_everything', parameters: {} },
    { operation: 'buffer', parameters: { layer: 'schools', distance: 0.01, unit: 'degrees' } },
    { operation: 'show_layer', parameters: { layer: 'hospitals' } },
  ]) {
    await expect(await runCommand(page, cmd)).toHaveAttribute('data-status', 'invalid');
  }
  await page.getByTestId('command-input').fill('<img src=x onerror=alert(1)>');
  await page.getByTestId('execute-btn').click();
  await expect(page.getByTestId('report-status')).toHaveAttribute('data-status', 'parse_error');
  await expect(page.locator('.layer-row')).toHaveCount(3);
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
});

test('hide_layer updates the layer panel', async ({ page }) => {
  await ready(page);
  const checkbox = page.locator('[data-layer-id="buildings"] input[type="checkbox"]');
  await expect(checkbox).toBeChecked();
  await runCommand(page, { operation: 'hide_layer', parameters: { layer: 'buildings' } });
  await expect(checkbox).not.toBeChecked();
});

test('switches the interface language', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#layers-title')).toHaveText('Layers');
  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('#layers-title')).toHaveText('Couches');
  await expect(page.locator('[data-layer-id="schools"] .layer-name')).toHaveText('Écoles');
});
