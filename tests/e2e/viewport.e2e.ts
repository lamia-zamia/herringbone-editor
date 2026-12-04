import assert from 'node:assert/strict';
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

for (const { workspace, name, first, last, row } of [
  { workspace: 'Atlas', name: 'Tileset atlas artwork', first: 2, last: 8, row: 4 },
  { workspace: 'Map', name: 'Generated map artwork', first: 0, last: 7, row: 4 },
  { workspace: 'Seams', name: 'Seam context artwork', first: 1, last: 6, row: 4 },
]) {
  test(`paints and erases across source tiles in one ${workspace} stroke`, async ({ page }) => {
    await page.goto('./');
    await page.locator('input[type=file]').setInputFiles(cornerFull);
    await page.getByRole('navigation', { name: 'Workspace', exact: true }).getByRole('button', { name: workspace, exact: true }).click();
    const canvas = page.getByRole('img', { name });
    await expect(canvas).toBeVisible();
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    const { art, source } = await geometry(canvas);
    const move = (column: number) => page.mouse.move(
      art.left + (column + 0.5) * art.width / source.width,
      art.top + (row + 0.5) * art.height / source.height,
    );
    const readout = page.locator('.pixel-readout');
    const tileIds: (string | undefined)[] = [];
    for (let column = first; column <= last; column++) {
      await move(column);
      await expect(readout).toHaveText(new RegExp(`^x ${column}, y ${row} · RGBA`));
      tileIds.push((await readout.textContent())?.match(/ · ([HV]\d+)$/)?.[1]);
    }
    expect(tileIds[0]).toBeDefined();
    expect(tileIds.at(-1)).toBeDefined();
    expect(new Set(tileIds.filter(Boolean)).size).toBeGreaterThan(1);
    const before = await samples(canvas);
    const paintedSample = [0, 0, 0, 255];
    const checkStroke = (after: number[], expected: number[], previous: number[]) => {
      for (let column = first; column <= last; column++) {
        const offset = (row * source.width + column) * 4;
        expect(after.slice(offset, offset + 4)).toEqual(tileIds[column - first] ? expected : previous.slice(offset, offset + 4));
      }
    };

    await page.keyboard.press('b');
    await move(first);
    await page.mouse.down();
    await move(last);
    await page.mouse.up();
    const painted = await samples(canvas);
    expect(painted).not.toEqual(before);
    checkStroke(painted, paintedSample, before);
    await page.keyboard.press('Control+z');
    await expect.poll(() => samples(canvas)).toEqual(before);
    await page.keyboard.press('Control+y');
    await expect.poll(() => samples(canvas)).toEqual(painted);

    await page.keyboard.press('e');
    await move(last);
    await page.mouse.down();
    await move(first);
    await page.mouse.up();
    const erased = await samples(canvas);
    checkStroke(erased, [0, 0, 0, 0], painted);
    await page.keyboard.press('Control+z');
    await expect.poll(() => samples(canvas)).toEqual(painted);
    await page.keyboard.press('Control+y');
    await expect.poll(() => samples(canvas)).toEqual(erased);
  });
}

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

test('separates symbolic seam matches from tiles eligible for the map', async ({ page }) => {
  await page.goto('./');
  const workspace = page.getByRole('navigation', { name: 'Workspace', exact: true });
  await page.getByRole('main').getByRole('button', { name: 'New tileset…' }).click();
  await page.getByRole('spinbutton', { name: 'Family 1', exact: true }).fill('2');
  await page.getByRole('button', { name: 'Create blank template' }).click();
  await page.getByRole('button', { name: 'Layout settings' }).click();
  await page.getByRole('spinbutton', { name: 'Family 1', exact: true }).fill('1');
  await page.getByRole('button', { name: 'Update target layout' }).click();
  await workspace.getByRole('button', { name: 'Seams', exact: true }).click();

  const inspector = page.getByRole('region', { name: 'Seam neighbours' });
  const mapMatches = inspector.getByRole('region', { name: 'Map-eligible matches' });
  const symbolicMatches = inspector.getByRole('region', { name: 'Symbolic matches only' });
  await expect(mapMatches.getByRole('button', { name: /^V\d+/ })).toHaveCount(1);
  const invalidNeighbour = symbolicMatches.getByRole('button', { name: /^V\d+/ });
  await expect(invalidNeighbour).toHaveCount(1);
  await invalidNeighbour.click();
  await expect(invalidNeighbour).toHaveClass(/highlighted/);

  const invalidTileId = await invalidNeighbour.getAttribute('title');
  assert(invalidTileId);
  await page.getByRole('button', { name: 'Tile browser', exact: true }).click();
  const browser = page.getByRole('complementary', { name: 'Tile browser' });
  await browser.getByTitle(invalidTileId, { exact: true }).click();
  await expect(inspector.getByText('The centre tile is excluded from map generation.')).toBeVisible();
  await expect(mapMatches).toHaveCount(0);
  await expect(symbolicMatches).toBeVisible();
});

test('opens a seam neighbour in Atlas and restores the Atlas camera on ordinary navigation', async ({ page }) => {
  await page.goto('./');
  await page.locator('input[type=file]').setInputFiles(cornerFull);
  const workspace = page.getByRole('navigation', { name: 'Workspace', exact: true });
  const openWorkspace = (name: string) => workspace.getByRole('button', { name, exact: true }).click();
  await openWorkspace('Seams');

  const inspector = page.getByRole('region', { name: 'Seam neighbours' });
  const neighbour = inspector.getByRole('button', { name: /^V\d+/ }).first();
  const tileId = await neighbour.getAttribute('title');
  assert(tileId);
  await neighbour.click();
  await page.getByRole('button', { name: 'Open in Atlas' }).click();
  await expect(page.getByRole('heading', { name: 'Tile ' + tileId, exact: true })).toBeVisible();

  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const fitted = (await geometry(atlas)).art;
  await openWorkspace('Map');
  await openWorkspace('Atlas');
  await expect.poll(async () => (await geometry(atlas)).art).toEqual(fitted);
});
