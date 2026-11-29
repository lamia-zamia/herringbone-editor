import { fileURLToPath } from 'node:url';
import { expect, test, type Locator } from '@playwright/test';

const cornerFull = fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url));

const geometry = (canvas: Locator) => canvas.evaluate((element: HTMLCanvasElement) => {
  const viewport = element.closest('.canvas-viewport');
  if (!viewport) throw new Error('Missing canvas viewport');
  return {
    art: element.getBoundingClientRect().toJSON(),
    stage: viewport.getBoundingClientRect().toJSON(),
    source: { width: element.width, height: element.height },
  };
});

const samples = (canvas: Locator) => canvas.evaluate((element: HTMLCanvasElement) => {
  const context = element.getContext('2d');
  if (!context) throw new Error('Missing artwork rendering context');
  return Array.from(context.getImageData(0, 0, element.width, element.height).data);
});

test('fits the whole seam neighbourhood and pans and zooms without changing its artwork', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 690 });
  await page.goto('./');
  await page.locator('input[type=file]').setInputFiles(cornerFull);
  await page.getByRole('navigation', { name: 'Workspace', exact: true }).getByRole('button', { name: 'Seams', exact: true }).click();

  const canvas = page.getByRole('img', { name: 'Seam context artwork' });
  await expect(canvas).toBeVisible();
  const initial = await geometry(canvas);
  // H0 has a 2 px short side and a 4×5 short-side neighbourhood in the corner fixture.
  expect(initial.source).toEqual({ width: 8, height: 10 });
  expect(initial.art.left).toBeGreaterThanOrEqual(initial.stage.left);
  expect(initial.art.right).toBeLessThanOrEqual(initial.stage.right);
  expect(initial.art.top).toBeGreaterThanOrEqual(initial.stage.top);
  expect(initial.art.bottom).toBeLessThanOrEqual(initial.stage.bottom);
  expect(initial.art.height).toBeGreaterThan(initial.stage.height / 2);

  const cursor = {
    x: Math.round(initial.art.left + initial.art.width * 0.62),
    y: Math.round(initial.art.top + initial.art.height * 0.54),
  };
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.wheel(0, -90);
  await expect.poll(async () => (await geometry(canvas)).art.width).toBeGreaterThan(initial.art.width);
  const zoomed = await geometry(canvas);
  expect((cursor.x - zoomed.art.left) / zoomed.art.width).toBeCloseTo((cursor.x - initial.art.left) / initial.art.width, 3);
  expect((cursor.y - zoomed.art.top) / zoomed.art.height).toBeCloseTo((cursor.y - initial.art.top) / initial.art.height, 3);

  const inspector = page.getByRole('region', { name: 'Seam neighbours' });
  await inspector.locator('.tile-card:not(.highlighted)').first().click();
  expect((await geometry(canvas)).art).toEqual(zoomed.art);

  const beforePan = await samples(canvas);
  await page.getByRole('button', { name: 'Pencil', exact: true }).click();
  await page.mouse.move(cursor.x, cursor.y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(cursor.x + 20, cursor.y - 25);
  await page.mouse.up();
  await page.keyboard.up('Space');
  const panned = await geometry(canvas);
  expect(panned.art.left - zoomed.art.left).toBeCloseTo(20, 1);
  expect(panned.art.top - zoomed.art.top).toBeCloseTo(-25, 1);
  expect(await samples(canvas)).toEqual(beforePan);

  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  expect((await geometry(canvas)).art).toEqual(initial.art);
});
