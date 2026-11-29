import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const atlasFile = fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url));

test('reports an oversized PNG without replacing the open atlas', async ({ page }) => {
  await page.goto('./');
  const picker = page.locator('input[type=file]');
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  await picker.setInputFiles(atlasFile);
  await expect(atlas).toHaveJSProperty('width', 125);

  const header = Buffer.from(readFileSync(atlasFile).subarray(0, 33));
  header.writeUInt32BE(8193, 16);
  await picker.setInputFiles({ name: 'over-budget.png', mimeType: 'image/png', buffer: header });

  await expect(page.getByText('png.resource-limit', { exact: true })).toBeVisible();
  await expect(page.getByTitle('corner-full.png', { exact: true })).toBeVisible();
  await expect(atlas).toHaveJSProperty('height', 239);
});

test('rejects an oversized embedded atlas and malformed UTF-8 while retaining the open document', async ({ page }) => {
  await page.goto('./');
  const picker = page.locator('input[type=file]');
  await picker.setInputFiles(atlasFile);
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  await expect(atlas).toHaveJSProperty('width', 125);

  const header = Buffer.from(readFileSync(atlasFile).subarray(0, 33));
  header.writeUInt32BE(8193, 16);
  const project = {
    format: 'herringbone-wang-project', version: 3, fileName: 'oversized.png', guides: false,
    sourcePng: header.toString('base64'), sourceTileIds: [], nextTileId: 0,
    config: { labelCounts: [1, 1, 1, 1], variantsX: 1, variantsY: 1 },
    mapSettings: { seed: 1, width: 1, height: 1 }, tiles: [], extensions: {},
  };
  await picker.setInputFiles({ name: 'oversized.wang.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await expect(page.getByRole('alert').filter({ hasText: '8193' })).toBeVisible();
  await expect(page.getByTitle('corner-full.png', { exact: true })).toBeVisible();

  await picker.setInputFiles({ name: 'malformed.wang.json', mimeType: 'application/json', buffer: Buffer.from([0xff]) });
  await expect(page.getByRole('alert').filter({ hasText: /UTF-8/i })).toBeVisible();
  await expect(atlas).toHaveJSProperty('width', 125);
});

test('a newer open cancels a pending import before either can change the document', async ({ page }) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    const terminate = Worker.prototype.terminate;
    const pending = new WeakSet<Worker>();
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
      if (message instanceof File && message.name === 'pending.png') {
        pending.add(this);
        document.documentElement.dataset.importPaused = 'true';
        return;
      }
      Reflect.apply(send, this, [message, options]);
    };
    Worker.prototype.terminate = function (this: Worker) {
      if (pending.has(this)) document.documentElement.dataset.importCanceled = 'true';
      terminate.call(this);
    };
  });
  await page.goto('./');
  const picker = page.locator('input[type=file]');
  await picker.setInputFiles(atlasFile);
  await expect(page.getByTitle('corner-full.png', { exact: true })).toBeVisible();

  const buffer = readFileSync(atlasFile);
  await picker.setInputFiles({ name: 'pending.png', mimeType: 'image/png', buffer });
  await expect(page.locator('html')).toHaveAttribute('data-import-paused', 'true');
  await expect(page.getByTitle('corner-full.png', { exact: true })).toBeVisible();

  await picker.setInputFiles({ name: 'newer.png', mimeType: 'image/png', buffer });
  await expect(page.locator('html')).toHaveAttribute('data-import-canceled', 'true');
  await expect(page.getByTitle('newer.png', { exact: true })).toBeVisible();
});
