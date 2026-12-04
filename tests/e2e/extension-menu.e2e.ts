import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { decodePng } from '../../src/png/decode-png';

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

test('hosts one artwork history and save point while reusing the viewport for a read-only surface', async ({ page }) => {
  await page.goto(new URL('../artwork-host/', fixtureUrl).href);
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  const dirty = page.getByRole('status', { name: 'Host dirty state' });
  const zoom = page.getByLabel('Zoom level');
  await expect(atlas).toBeVisible();
  await expect(page.getByRole('button', { name: 'File', exact: true })).toHaveCount(0);
  await expect(page.locator('header')).toHaveCount(1);
  await page.keyboard.press('b');
  const position = await atlas.evaluate((canvas: HTMLCanvasElement) => {
    const zoom = canvas.getBoundingClientRect().width / canvas.width;
    return { x: 2.5 * zoom, y: 4.5 * zoom };
  });
  await atlas.click({ position });
  await expect(dirty).toHaveText('Unsaved artwork');
  await expect(page.getByTitle('Host artwork · H0')).toBeVisible();
  await page.getByRole('button', { name: 'Capture raw artwork' }).click();
  await expect(page.getByRole('status', { name: 'Raw snapshot sample' })).toHaveText('0, 0, 0, 255');
  await page.getByRole('button', { name: 'Save host project' }).click();
  await expect(page.getByRole('status', { name: 'Embedded snapshot' })).toHaveText('Serialized');
  await expect(dirty).toHaveText('Saved artwork');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const artworkZoom = await zoom.textContent();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Generated map artwork' })).toBeVisible();
  await page.getByRole('button', { name: 'Atlas', exact: true }).click();
  await expect(atlas).toBeVisible();
  await expect(zoom).toHaveText(artworkZoom ?? '');
  await expect(page.getByRole('button', { name: 'Pencil', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Show viewer' }).click();
  await expect(atlas).toBeHidden();
  const viewer = page.getByRole('img', { name: 'Read-only frame' });
  await viewer.click();
  await expect(page.getByTitle('Material · Test layer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pencil', exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(dirty).toHaveText('Saved artwork');

  await page.getByRole('button', { name: 'Show artwork' }).click();
  await expect(atlas).toBeVisible();
  await expect(zoom).toHaveText(artworkZoom ?? '');
  await page.keyboard.press('Control+z');
  await expect(dirty).toHaveText('Unsaved artwork');
  await page.keyboard.press('Control+y');
  await expect(dirty).toHaveText('Saved artwork');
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
  await expect.poll(async () => {
    // Expanding diagnostics can resize the viewport and change its fit zoom.
    await atlas.hover({ position: await pixelPosition() });
    return readout.textContent();
  }).toBe(edited);
  await expect(fileName).toHaveText('corner-full.png · Unsaved');

  await page.keyboard.press('Control+z');
  await expect(readout).toHaveText(original ?? '');
  await expect(fileName).toHaveText('corner-full.png');
  await expect(footer.getByText('External validation enabled.')).toBeVisible();
});

test('uses extension paint, inspection and display overlays on exact RGBA artwork', async ({ page }) => {
  await page.goto(fixtureUrl + '?artwork');
  const fixture = fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url));
  await page.locator('input[type=file]').setInputFiles(fixture);
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  const readout = page.locator('.pixel-readout');
  const pixelPosition = (x: number) => atlas.evaluate((canvas: HTMLCanvasElement, pixelX) => {
    const zoom = canvas.getBoundingClientRect().width / canvas.width;
    return { x: (pixelX + 0.5) * zoom, y: 4.5 * zoom };
  }, x);

  await page.getByRole('button', { name: 'Choose foreground sample' }).click();
  await page.getByRole('button', { name: 'Choose secondary sample' }).click();
  await page.getByRole('button', { name: 'Pencil', exact: true }).click();
  await atlas.click({ position: await pixelPosition(2) });
  await expect(readout).toContainText('RGBA 35, 69, 103, 56');
  await atlas.click({ position: await pixelPosition(3), button: 'right' });
  await expect(readout).toContainText('RGBA 19, 87, 155, 36');

  const highlight = page.locator('.artwork-overlays path[fill="#65432166"]');
  await expect(highlight).toHaveCount(0);
  const extensions = page.getByRole('button', { name: 'Tools and overlays', exact: true });
  await extensions.click();
  const highlightControl = page.getByRole('checkbox', { name: 'Test highlight' });
  await highlightControl.check();
  await page.locator('.editor-brand').click();
  await expect(highlightControl).toBeHidden();
  await expect(highlight).toHaveAttribute('d', 'M2,4h1v1h-1Z');

  await atlas.hover({ position: await pixelPosition(3) });
  await page.keyboard.press('Control+z');
  await expect(readout).not.toContainText('RGBA 19, 87, 155, 36');
  await page.keyboard.press('Control+z');
  await expect(highlight).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(highlight).toHaveCount(1);
  await page.keyboard.press('Control+y');
  await expect(readout).toContainText('RGBA 19, 87, 155, 36');

  await page.getByRole('button', { name: 'Eyedropper', exact: true }).click();
  await atlas.click({ position: await pixelPosition(3) });
  await page.getByRole('button', { name: 'Foreground color', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'RGBA paint colour' })).toHaveValue('#13579B24');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Test menu', exact: true }).click();
  await page.getByRole('button', { name: 'Toggle validation' }).click();
  await expect(highlight).toHaveCount(0);
  const refreshedHighlight = page.locator('.artwork-overlays path[fill="#23456766"]');
  await expect(refreshedHighlight).toHaveAttribute('d', 'M2,4h1v1h-1Z');
  await page.getByRole('contentinfo').getByText('2 diagnostics', { exact: true }).click();
  await page.getByRole('button', { name: 'Go to H0 (1, 1)' }).click();
  await expect(readout).toContainText('x 2, y 4 · RGBA 35, 69, 103, 56');
  const alignmentError = await refreshedHighlight.evaluate((path) => {
    const canvas = path.closest('.artwork-surface')?.querySelector('canvas');
    if (!canvas) throw new Error('The overlay has no artwork canvas.');
    const { x, y, width } = canvas.getBoundingClientRect();
    const mark = path.getBoundingClientRect();
    const zoom = width / canvas.width;
    return Math.max(Math.abs(mark.x - x - zoom * 2), Math.abs(mark.y - y - zoom * 4), Math.abs(mark.width - zoom));
  });
  expect(alignmentError).toBeLessThan(1);
  await page.getByText('Pixel details', { exact: true }).click();
  await expect(page.getByLabel('Pixel details')).toContainText('Enabled');

  await page.getByRole('button', { name: 'File', exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PNG…' }).click()]);
  const exported = decodePng(readFileSync(await download.path()));
  expect([exported.width, exported.height]).toEqual([125, 239]);
  // Pillow RGBA hash of the fixture with only (2, 4) and (3, 4) replaced by the selected samples.
  expect(createHash('sha256').update(exported.pixels).digest('hex')).toBe('f52775e7ae9e15ebb6fc7060b249c8327a98b3a1ab187adbd0b81a69dad69191');
});

test('limits rendered extension marks and keeps built-in outlines', async ({ page }) => {
  await page.goto(fixtureUrl + '?dense');
  await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url)));
  const notice = page.getByRole('status').filter({ hasText: 'Extension overlay limit reached. Some marks are hidden.' });
  await expect(notice).toBeVisible();
  const denseMarks = page.locator('.artwork-overlays path[stroke="#876543"]');
  expect((await denseMarks.getAttribute('d'))?.match(/M/g)).toHaveLength(16_384);
  const headerOutline = page.locator('.artwork-overlays path[stroke="#e0007a"]');
  await expect(headerOutline).toBeVisible();

  await page.getByRole('button', { name: 'Tools and overlays', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Dense marks' }).uncheck();
  await expect(notice).toHaveCount(0);
  await expect(denseMarks).toHaveCount(0);
  await expect(headerOutline).toBeVisible();
});
