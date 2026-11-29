import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let fixtureUrl: string;

test.beforeAll(async () => {
  server = await createServer({ logLevel: 'warn', server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Test editor did not bind a TCP port.');
  fixtureUrl = `http://127.0.0.1:${address.port}${server.config.base}tests/fixtures/extension-menu/`;
});

test.afterAll(async () => {
  await server.close();
});

for (const [invalid, message] of [
  ['id', 'Invalid menu ID "invalid id".'],
  ['duplicate-id', 'Duplicate menu ID "test-menu". IDs must be unique.'],
  ['duplicate-label', 'Duplicate action label "Record focus" in menu "duplicate-label".'],
] as const) {
  test(`rejects menu registration with ${invalid}`, async ({ page }) => {
    await page.goto(fixtureUrl + '?invalid=' + invalid);
    await expect(page.getByRole('status', { name: 'Action result' })).toHaveText(message);
    await expect(page.locator('#root')).toBeEmpty();
  });
}

test('registers menus and runs actions with keyboard navigation and focus restoration', async ({ page }) => {
  await page.goto(fixtureUrl);
  const menuBar = page.getByRole('navigation', { name: 'Editor commands' });
  const menu = menuBar.getByRole('button', { name: 'Test menu', exact: true });
  const secondMenu = menuBar.getByRole('button', { name: 'Second menu' });
  const record = menuBar.getByRole('button', { name: 'Record focus' });
  const reject = menuBar.getByRole('button', { name: 'Reject', exact: true });
  await expect(menu).toBeVisible();
  await expect(secondMenu).toBeVisible();
  const popupId = await secondMenu.getAttribute('aria-controls');
  await expect(page.locator(`[id="${popupId}"]`)).toHaveCount(1);

  await menu.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(secondMenu).toHaveAttribute('aria-expanded', 'false');
  await menu.press('ArrowDown');
  await expect(record).toBeFocused();
  await record.press('ArrowUp');
  await expect(reject).toBeFocused();
  await reject.press('Escape');
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');

  await menu.press('Enter');
  await menu.press('Home');
  await expect(record).toBeFocused();
  await record.press('Enter');
  await expect(page.getByRole('status', { name: 'Action result' })).toHaveText('1: Test menu');
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('reports thrown and rejected menu actions and remains usable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(fixtureUrl);
  const menu = page.getByRole('button', { name: 'Test menu', exact: true });
  for (const [action, message] of [['Throw', 'Test synchronous failure'], ['Reject', 'Test asynchronous failure']] as const) {
    await menu.click();
    await page.getByRole('button', { name: action, exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(`Menu "Test menu" action "${action}" failed. Error: ${message}`);
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
  }
  await menu.click();
  await page.getByRole('button', { name: 'Record focus' }).click();
  await expect(page.getByRole('status', { name: 'Action result' })).toHaveText('1: Test menu');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('ignores an earlier action rejection after a newer action succeeds', async ({ page }) => {
  await page.goto(fixtureUrl);
  const menu = page.getByRole('button', { name: 'Test menu', exact: true });
  await menu.click();
  await page.getByRole('button', { name: 'Wait to reject' }).click();
  await menu.click();
  await page.getByRole('button', { name: 'Record focus' }).click();
  await expect(page.getByRole('status', { name: 'Action result' })).toHaveText('1: Test menu');

  await page.getByRole('button', { name: 'Reject pending action' }).click();
  // Give the rejection handler and React a chance to render an alert before asserting its absence.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('refreshes external diagnostics while preserving unsaved artwork and history', async ({ page }) => {
  await page.goto(fixtureUrl);
  const menu = page.getByRole('button', { name: 'Test menu', exact: true });
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  const readout = page.locator('.pixel-readout');
  const fileName = page.locator('.editor-filename');
  const footer = page.getByRole('contentinfo');
  await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url)));
  await expect(atlas).toBeVisible();
  const pixelPosition = () => atlas.evaluate((canvas: HTMLCanvasElement) => {
    const zoom = canvas.getBoundingClientRect().width / canvas.width;
    return { x: 2.5 * zoom, y: 4.5 * zoom };
  });
  await atlas.hover({ position: await pixelPosition() });
  await expect(readout).toHaveText(/x 2, y 4 · RGBA .* · H0$/);
  const original = await readout.textContent();
  await page.keyboard.press('b');
  await atlas.click({ position: await pixelPosition() });
  await expect(fileName).toHaveText('corner-full.png · Unsaved');
  const edited = await readout.textContent();
  expect(edited).not.toBe(original);

  await menu.click();
  await page.getByRole('button', { name: 'Toggle validation' }).click();
  await footer.getByText('2 diagnostics', { exact: true }).click();
  await expect(footer.getByText('External validation enabled.')).toBeVisible();
  await atlas.hover({ position: await pixelPosition() });
  await expect(readout).toHaveText(edited ?? '');
  await expect(fileName).toHaveText('corner-full.png · Unsaved');

  await page.keyboard.press('Control+z');
  await expect(readout).toHaveText(original ?? '');
  await expect(fileName).toHaveText('corner-full.png');
  await expect(footer.getByText('External validation enabled.')).toBeVisible();
});
