import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

const atlasFile = fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url));

const recoveryList = (page: Page) => page.getByRole('list', { name: 'Recovery snapshots' });
const preferredRecoveryId = (page: Page) => page.evaluate(() => sessionStorage.getItem('recent-projects:/herringbone-editor/'));

async function discard(page: Page, button: Locator, confirm: boolean): Promise<void> {
  const dialog = page.waitForEvent('dialog').then((prompt) => confirm ? prompt.accept() : prompt.dismiss());
  await Promise.all([button.click(), dialog]);
}

async function storesSnapshot(page: Page, id: string): Promise<boolean> {
  return page.evaluate((snapshotId) => new Promise<boolean>((resolve, reject) => {
    const request = indexedDB.open('herringbone-wang-editor');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const read = database.transaction('recovery').objectStore('recovery').getKey('project:/herringbone-editor/' + snapshotId);
      read.onsuccess = () => resolve(read.result !== undefined);
      read.onerror = () => reject(read.error);
      database.close();
    };
  }), id);
}

async function createUnsavedSnapshot(page: Page): Promise<string> {
  await page.goto('./');
  await page.locator('input[type=file]').setInputFiles(atlasFile);
  const canvas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  await expect(canvas).toBeVisible();
  await expect.poll(() => preferredRecoveryId(page)).not.toBeNull();
  const originalId = await preferredRecoveryId(page);
  if (!originalId) throw new Error('Expected a recovery snapshot after opening the atlas.');

  await page.keyboard.press('b');
  const position = await canvas.evaluate((element: HTMLCanvasElement) => {
    const zoom = element.getBoundingClientRect().width / element.width;
    return { x: 2.5 * zoom, y: 4.5 * zoom };
  });
  await canvas.click({ position });
  return originalId;
}

test('keeps an untouched restored snapshot recoverable when another tab tries to discard it', async ({ page, context }) => {
  const originalId = await createUnsavedSnapshot(page);
  const canvas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  const watcher = await context.newPage();
  await watcher.goto('./');
  const original = recoveryList(watcher).getByRole('listitem').filter({ hasText: 'Unsaved' });
  await expect(original).toBeVisible();

  await page.reload();
  await recoveryList(page).getByRole('button', { name: 'Restore last session', exact: true }).click();
  await expect(canvas).toBeVisible();

  await discard(watcher, original.getByRole('button', { name: 'Discard recovery for corner-full.png' }), true);
  await expect(watcher.getByRole('status').filter({ hasText: 'in use by an open document or a pending write' })).toBeVisible();

  await page.reload();
  await expect(recoveryList(page).getByRole('listitem').filter({ hasText: 'Unsaved' })).toHaveCount(1);
  expect(await preferredRecoveryId(page)).toBe(originalId);
  expect(await storesSnapshot(page, originalId)).toBe(true);
  await recoveryList(page).getByRole('button', { name: 'Restore last session', exact: true }).click();
  await expect(canvas).toBeVisible();
});

test('saving a restored copy retains the source until a confirmed discard and updates other tabs', async ({ page, context }) => {
  const originalId = await createUnsavedSnapshot(page);
  const canvas = page.getByRole('img', { name: 'Tileset atlas artwork' });

  const watcher = await context.newPage();
  await watcher.goto('./');
  const original = recoveryList(watcher).getByRole('listitem').filter({ hasText: 'Unsaved' });
  await expect(original).toBeVisible();

  await page.reload();
  await recoveryList(page).getByRole('button', { name: 'Restore last session', exact: true }).click();
  await expect(canvas).toBeVisible();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  await download;
  await expect.poll(() => preferredRecoveryId(page)).not.toBe(originalId);
  const savedId = await preferredRecoveryId(page);
  if (!savedId) throw new Error('Expected a separate recovery snapshot after saving the restored copy.');
  await expect(recoveryList(watcher).getByRole('listitem')).toHaveCount(2);
  await expect(original).toBeVisible();

  const observer = await context.newPage();
  await observer.goto('./');
  await expect(recoveryList(observer).getByRole('listitem')).toHaveCount(2);
  const discardOriginal = original.getByRole('button', { name: 'Discard recovery for corner-full.png' });
  await discard(watcher, discardOriginal, false);
  await expect(original).toBeVisible();
  expect(await storesSnapshot(watcher, originalId)).toBe(true);
  await discard(watcher, discardOriginal, true);
  await expect(recoveryList(observer).getByRole('listitem')).toHaveCount(1);
  await expect(recoveryList(watcher).getByRole('listitem')).toHaveCount(1);
  expect(await storesSnapshot(watcher, originalId)).toBe(false);
  expect(await storesSnapshot(watcher, savedId)).toBe(true);
});

test('protects a live recovery record and pending writes after its document is replaced', async ({ page, context }) => {
  await page.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage;
    let initialWrites = 0;
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
      const send = () => Reflect.apply(postMessage, this, [message, options]);
      if (typeof message === 'object' && message && 'entry' in message
        && typeof message.entry === 'object' && message.entry && 'fileName' in message.entry
        && message.entry.fileName === 'corner-full.png' && ++initialWrites === 2) {
        document.documentElement.dataset.recoveryBlocked = 'true';
        window.addEventListener('resume-recovery', send, { once: true });
      } else {
        send();
      }
    };
  });
  await page.goto('./');
  await page.locator('input[type=file]').setInputFiles(atlasFile);
  await expect.poll(() => preferredRecoveryId(page)).not.toBeNull();
  const originalId = await preferredRecoveryId(page);
  if (!originalId) throw new Error('Expected a recovery snapshot after opening the atlas.');

  const viewer = await context.newPage();
  await viewer.goto('./');
  const discardOriginal = recoveryList(viewer).getByRole('button', { name: 'Discard recovery for corner-full.png' });
  const blocked = viewer.getByRole('status').filter({ hasText: 'in use by an open document or a pending write' });
  await discard(viewer, discardOriginal, true);
  await expect(blocked).toBeVisible();

  await page.locator('input[type=file]').setInputFiles({
    name: 'replacement.png', mimeType: 'image/png', buffer: readFileSync(atlasFile),
  });
  await expect(page.locator('.editor-filename')).toHaveText('replacement.png');
  await expect(page.locator('html')).toHaveAttribute('data-recovery-blocked', 'true');
  await discard(viewer, discardOriginal, true);
  await expect(blocked).toBeVisible();
  expect(await storesSnapshot(viewer, originalId)).toBe(true);

  await page.evaluate(() => window.dispatchEvent(new Event('resume-recovery')));
  await expect.poll(() => preferredRecoveryId(page)).not.toBe(originalId);
  await expect(recoveryList(viewer).getByRole('button', { name: 'Discard recovery for replacement.png' })).toBeVisible();
  await discard(viewer, discardOriginal, true);
  await expect(discardOriginal).toHaveCount(0);
  expect(await storesSnapshot(viewer, originalId)).toBe(false);
});

test('automatically evicts old clean snapshots once they are no longer in use', async ({ page, context }) => {
  await page.goto('./');
  await page.locator('input[type=file]').setInputFiles(atlasFile);
  await expect.poll(() => preferredRecoveryId(page)).not.toBeNull();
  const originalId = await preferredRecoveryId(page);
  if (!originalId) throw new Error('Expected a clean recovery snapshot.');
  await page.reload();
  await recoveryList(page).getByRole('button', { name: 'Restore last session', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Tileset atlas artwork' })).toBeVisible();

  const writer = await context.newPage();
  await writer.goto('./');
  const buffer = readFileSync(atlasFile);
  const writeCleanSnapshot = async (name: string) => {
    const previousId = await preferredRecoveryId(writer);
    await writer.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer });
    await expect(writer.locator('.editor-filename')).toHaveText(name);
    await expect.poll(() => preferredRecoveryId(writer)).not.toBe(previousId);
  };
  for (let index = 1; index <= 6; index++) await writeCleanSnapshot('copy-' + index + '.png');

  const viewer = await context.newPage();
  await viewer.goto('./');
  await expect(recoveryList(viewer).getByRole('listitem')).toHaveCount(6);
  await expect(recoveryList(viewer).getByRole('button', { name: 'Discard recovery for copy-1.png' })).toHaveCount(0);
  expect(await storesSnapshot(viewer, originalId)).toBe(true);

  await page.close();
  await writeCleanSnapshot('copy-7.png');
  await expect(recoveryList(viewer).getByRole('listitem')).toHaveCount(5);
  expect(await storesSnapshot(viewer, originalId)).toBe(false);
});

test('retries a transient IndexedDB write failure without another document edit', async ({ page }) => {
  await page.route('**/project-recovery.worker-*.js', async (route) => {
    const response = await route.fetch();
    const injectWriteFailure = `
      const put = IDBObjectStore.prototype.put;
      let failed = false;
      IDBObjectStore.prototype.put = function (...args) {
        if (!failed) {
          failed = true;
          throw new DOMException('Test interrupted write', 'AbortError');
        }
        return put.apply(this, args);
      };
    `;
    await route.fulfill({ response, body: injectWriteFailure + await response.text() });
  });
  await page.goto('./');
  await page.locator('input[type=file]').setInputFiles(atlasFile);
  await expect.poll(() => preferredRecoveryId(page)).not.toBeNull();
  const id = await preferredRecoveryId(page);
  if (!id) throw new Error('Expected a recovery snapshot after retry.');
  expect(await storesSnapshot(page, id)).toBe(true);
});
