import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { decodePng } from '../../src/png/decode-png';

const cornerFull = fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url));
// Pillow RGBA hash of corner-full.png, as in src/format-stb/export-atlas.test.ts.
const cornerFullSamples = '9d3d3fb333aba78cab7d05f13966c980951cb285f18c9c69970f51b0cd3e9039';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function openFile(page: Page, path: string): Promise<Locator> {
  await page.locator('input[type=file]').setInputFiles(path);
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  await expect(atlas).toBeVisible();
  return atlas;
}

async function switchWorkspace(page: Page, next: string): Promise<void> {
  const button = page.getByRole('navigation', { name: 'Workspace', exact: true }).getByRole('button', { name: next, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-current', 'page');
}

// Recovery saves shortly after each change and shows nothing, so tests wait on the stored snapshot itself.
const readRecovery = (page: Page) => page.evaluate(() => new Promise<unknown>((resolve, reject) => {
  const request = indexedDB.open('herringbone-wang-editor');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const database = request.result;
    if (!database.objectStoreNames.contains('recovery')) return resolve(undefined);
    const storage = sessionStorage.getItem('recent-projects:/herringbone-editor/');
    const { preferred: id } = JSON.parse(storage ?? '{}') as { preferred?: string };
    if (!id) {
      database.close();
      resolve(undefined);
      return;
    }
    const read = database.transaction('recovery').objectStore('recovery').get('project:/herringbone-editor/' + id);
    read.onsuccess = () => resolve(read.result);
    database.close();
  };
}));

/** Centre of an atlas pixel in the canvas's CSS box. */
async function pixelPosition(atlas: Locator, x: number, y: number) {
  const zoom = await atlas.evaluate((canvas: HTMLCanvasElement) => canvas.getBoundingClientRect().width / canvas.width);
  return { x: (x + 0.5) * zoom, y: (y + 0.5) * zoom };
}

test('lists the source and serves both license files from the Help menu', async ({ page }) => {
  await page.goto('./');
  const help = page.getByRole('button', { name: 'Help', exact: true });
  await help.click();
  await help.press('ArrowDown');
  const source = page.getByRole('link', { name: 'Source code' });
  await expect(source).toBeFocused();
  await expect(source).toHaveAttribute('href', 'https://github.com/lamia-zamia/herringbone-editor');

  const notices = [
    { label: 'License (AGPL v3)', markers: ['GNU AFFERO GENERAL PUBLIC LICENSE'] },
    { label: 'Third-party notices', markers: ['fast-png', 'scheduler', 'Pako zlib notice', 'Vite module-preload polyfill'] },
  ];
  for (const { label, markers } of notices) {
    const href = await page.getByRole('link', { name: label, exact: true }).getAttribute('href');
    expect(href).toBeTruthy();
    const response = await page.request.get(new URL(href ?? '', page.url()).href);
    expect(response.ok()).toBe(true);
    const text = await response.text();
    for (const marker of markers) expect(text).toContain(marker);
  }
});

test('opens an atlas, generates a map in the worker and exports exact samples', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('./');
  await openFile(page, cornerFull);

  await switchWorkspace(page, 'Map');
  await expect(page.getByText('Every touching connector matches.')).toBeVisible();
  await page.getByRole('button', { name: 'Map settings', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Width' }).fill('400');
  await page.getByRole('spinbutton', { name: 'Height' }).fill('400');
  await page.getByRole('button', { name: 'Map settings', exact: true }).click();
  const generated = page.getByRole('img', { name: 'Generated map artwork' });
  await expect(generated).toHaveJSProperty('width', 400);
  await expect(generated).toHaveJSProperty('height', 400);
  await expect(page.getByText('Every touching connector matches.')).toBeVisible();
  const clippedAlpha = await generated.evaluate((canvas: HTMLCanvasElement) => canvas.getContext('2d')?.getImageData(399, 399, 1, 1).data[3]);
  expect(clippedAlpha).toBe(255);

  await page.getByRole('button', { name: 'File', exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PNG…' }).click()]);
  expect(download.suggestedFilename()).toBe('corner-full-edited.png');
  const exported = decodePng(readFileSync(await download.path()));
  expect(createHash('sha256').update(exported.pixels).digest('hex')).toBe(cornerFullSamples);
  expect(errors).toEqual([]);
});

test('a newer PNG export cancels the pending encoder and leaves the source available', async ({ page }) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    const terminate = Worker.prototype.terminate;
    const paused = new Set<Worker>();
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
      if (message && typeof message === 'object' && 'pixels' in message && message.pixels instanceof Uint8Array && paused.size === 0) {
        paused.add(this);
        const transferred = !Array.isArray(options) && options?.transfer?.[0] === message.pixels.buffer;
        document.documentElement.dataset.exportPaused = String(transferred);
        return;
      }
      Reflect.apply(send, this, [message, options]);
    };
    Worker.prototype.terminate = function (this: Worker) {
      if (paused.has(this)) document.documentElement.dataset.exportCanceled = 'true';
      terminate.call(this);
    };
  });
  await page.goto('./');
  await openFile(page, cornerFull);
  const file = page.getByRole('button', { name: 'File', exact: true });
  const exportPng = page.getByRole('button', { name: 'Export PNG…' });
  await file.click();
  await exportPng.click();
  await expect(page.locator('html')).toHaveAttribute('data-export-paused', 'true');

  await file.click();
  const [download] = await Promise.all([page.waitForEvent('download'), exportPng.click()]);
  await expect(page.locator('html')).toHaveAttribute('data-export-canceled', 'true');
  const exported = decodePng(readFileSync(await download.path()));
  expect(createHash('sha256').update(exported.pixels).digest('hex')).toBe(cornerFullSamples);
});

test('browses tile ranges and follows a tile selected from the atlas', async ({ page }) => {
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  const range = page.getByRole('combobox', { name: 'Horizontal tile range' });
  const lastTile = page.getByTitle('H383', { exact: true });
  await expect(lastTile).toHaveCount(0);
  await range.selectOption({ label: '289–384' });
  await expect(lastTile).toBeVisible();
  await range.selectOption({ label: '1–96' });

  // H383 starts at (106, 118) in the independent corner-full fixture manifest.
  await atlas.click({ position: await pixelPosition(atlas, 106, 118) });
  await expect(range).toHaveValue('3');
  await expect(lastTile).toHaveClass(/\bselected\b/);

  await range.selectOption({ label: '1–96' });
  await page.getByTitle('V0', { exact: true }).click();
  await atlas.click({ position: await pixelPosition(atlas, 106, 118) });
  await expect(range).toHaveValue('3');

  await page.getByRole('button', { name: 'Vertical tiles', exact: true }).click();
  await expect(range).toHaveCount(0);
  await page.getByRole('button', { name: 'Horizontal tiles', exact: true }).click();
  await expect(range).toHaveValue('3');
  await expect(lastTile).toHaveClass(/\bselected\b/);
});

test('reports transparent pixels where a tile was removed and restores the sample on undo', async ({ page }) => {
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  const readout = page.locator('.pixel-readout');
  const hoverTile = async () => atlas.hover({ position: await pixelPosition(atlas, 2, 4) });
  await hoverTile();
  await expect(readout).toHaveText(/x 2, y 4 · RGBA .* · H0$/);
  const originalSample = await readout.textContent();

  await page.getByText('Tile actions', { exact: true }).click();
  await page.getByRole('button', { name: 'Remove tile from draft' }).click();
  await hoverTile();
  await expect(readout).toHaveText('x 2, y 4 · RGBA 0, 0, 0, 0');

  await page.keyboard.press('Control+z');
  await hoverTile();
  await expect(readout).toHaveText(originalSample ?? '');
});

test('paints a pixel, then restores it from recovery and from a saved project', async ({ page }, testInfo) => {
  const errors = collectErrors(page);
  await page.goto('./');
  let atlas = await openFile(page, cornerFull);
  const readout = page.locator('.pixel-readout');
  const painted = 'x 2, y 4 · RGBA 17, 34, 51, 0 · H0';
  await expect.poll(() => readRecovery(page)).toBeDefined();
  const unpainted = await readRecovery(page);

  await page.keyboard.press('b');
  await expect(page.getByRole('button', { name: 'Pencil', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Foreground color', exact: true }).click();
  await page.getByRole('textbox', { name: 'RGBA paint colour' }).fill('#11223300');
  await page.getByRole('button', { name: 'Close color picker' }).click();
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect(readout).toHaveText(painted);
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');

  await page.getByRole('button', { name: 'File', exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save project…' }).click()]);
  expect(download.suggestedFilename()).toBe('corner-full.wang.json');
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png');
  const projectPath = testInfo.outputPath('corner-full.wang.json');
  await download.saveAs(projectPath);

  await expect.poll(async () => (await readRecovery(page)) !== unpainted).toBe(true);
  await page.reload();
  const restore = page.getByRole('button', { name: 'Restore last session' });
  await restore.click();
  atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  await atlas.hover({ position: await pixelPosition(atlas, 2, 4) });
  await expect(readout).toHaveText(painted);

  await page.reload();
  atlas = await openFile(page, projectPath);
  await atlas.hover({ position: await pixelPosition(atlas, 2, 4) });
  await expect(readout).toHaveText(painted);
  expect(errors).toEqual([]);
});

test('keeps unsaved edits when replacement is canceled and recovers them after replacement', async ({ page }) => {
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  const fileName = page.locator('.editor-filename');
  await page.keyboard.press('b');
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect(fileName).toHaveText('corner-full.png · Unsaved');
  const painted = await page.locator('.pixel-readout').textContent();

  await page.keyboard.press('Control+z');
  await expect(fileName).toHaveText('corner-full.png');
  await page.keyboard.press('Control+y');
  await expect(fileName).toHaveText('corner-full.png · Unsaved');

  const replacement = { name: 'replacement.png', mimeType: 'image/png', buffer: readFileSync(cornerFull) };
  const chooseReplacement = () => page.locator('input[type=file]').setInputFiles(replacement);
  const cancel = page.waitForEvent('dialog').then(async (dialog) => {
    expect(dialog.message()).toContain('unsaved changes to corner-full.png');
    await dialog.dismiss();
  });
  await Promise.all([chooseReplacement(), cancel]);
  await expect(fileName).toHaveText('corner-full.png · Unsaved');
  await expect(page.locator('.pixel-readout')).toHaveText(painted ?? '');

  const confirm = page.waitForEvent('dialog').then((dialog) => dialog.accept());
  await Promise.all([chooseReplacement(), confirm]);
  await expect(fileName).toHaveText('replacement.png');
  await expect.poll(() => readRecovery(page)).toContain('"fileName":"replacement.png"');
  await page.reload();
  await page.getByRole('button', { name: 'Restore corner-full.png' }).click();
  await expect(fileName).toHaveText('corner-full.png · Unsaved');
  await atlas.hover({ position: await pixelPosition(atlas, 2, 4) });
  await expect(page.locator('.pixel-readout')).toHaveText(painted ?? '');
});

test('recovers the last document of each tab when both write snapshots', async ({ page, context }) => {
  const secondTab = await context.newPage();
  await Promise.all([page.goto('./'), secondTab.goto('./')]);
  await Promise.all([
    openFile(page, cornerFull),
    secondTab.locator('input[type=file]').setInputFiles({ name: 'other.png', mimeType: 'image/png', buffer: readFileSync(cornerFull) }),
  ]);
  await expect(secondTab.locator('.editor-filename')).toHaveText('other.png');
  await Promise.all([page, secondTab].map(async (tab) => {
    await expect.poll(() => readRecovery(tab)).toBeDefined();
    const unpainted = await readRecovery(tab);
    await tab.keyboard.press('b');
    const atlas = tab.getByRole('img', { name: 'Tileset atlas artwork' });
    await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
    await expect.poll(async () => (await readRecovery(tab)) !== unpainted).toBe(true);
  }));
  await Promise.all([page.reload(), secondTab.reload()]);
  await Promise.all([
    page.getByRole('button', { name: 'Restore last session' }).click(),
    secondTab.getByRole('button', { name: 'Restore last session' }).click(),
  ]);
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');
  await expect(secondTab.locator('.editor-filename')).toHaveText('other.png · Unsaved');
});

test('restores the saved revision status with the latest snapshot from another tab', async ({ page, context }) => {
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  await expect.poll(() => readRecovery(page)).toBeDefined();
  const unpainted = await readRecovery(page);
  const secondTab = await context.newPage();
  await secondTab.goto('./');
  const restore = secondTab.getByRole('button', { name: 'Restore last session' });
  await expect(restore).toBeVisible();

  await page.keyboard.press('b');
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect.poll(async () => (await readRecovery(page)) !== unpainted).toBe(true);
  await restore.click();
  await expect(secondTab.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');
});

test('updates recovery listings across tabs and keeps unsaved snapshots past the clean limit', async ({ page, context }) => {
  const watcher = await context.newPage();
  await watcher.goto('./');
  const restoreLast = watcher.getByRole('button', { name: 'Restore last session' });
  await expect(restoreLast).toBeHidden();
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  await expect(restoreLast).toBeVisible();
  await page.keyboard.press('b');
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');
  const painted = await page.locator('.pixel-readout').textContent();
  page.once('dialog', (dialog) => dialog.accept());

  const buffer = readFileSync(cornerFull);
  for (let index = 0; index < 6; index++) {
    const fileName = `clean-${index}.png`;
    await page.locator('input[type=file]').setInputFiles({ name: fileName, mimeType: 'image/png', buffer });
    await expect(page.locator('.editor-filename')).toHaveText(fileName);
    await expect.poll(() => readRecovery(page)).toContain(`"fileName":"${fileName}"`);
    const oldestClean = watcher.getByRole('button', { name: 'Restore clean-0.png', exact: true });
    if (index === 1) await expect(oldestClean).toBeVisible();
    if (index === 5) await expect(oldestClean).toBeHidden();
  }

  await watcher.getByRole('button', { name: 'Restore corner-full.png', exact: true }).click();
  await expect(watcher.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');
  const restored = watcher.getByRole('img', { name: 'Tileset atlas artwork' });
  await restored.hover({ position: await pixelPosition(restored, 2, 4) });
  await expect(watcher.locator('.pixel-readout')).toHaveText(painted ?? '');
});

async function pauseDirtyRecovery(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage;
    let paused = true;
    window.addEventListener('resume-recovery', () => { paused = false; }, { once: true });
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
      const send = () => Reflect.apply(postMessage, this, [message, options]);
      if (paused && typeof message === 'object' && message !== null && 'entry' in message
        && typeof message.entry === 'object' && message.entry !== null && 'dirty' in message.entry && message.entry.dirty === true) {
        document.documentElement.dataset.recoveryBlocked = 'true';
        window.addEventListener('resume-recovery', send, { once: true });
      } else {
        send();
      }
    };
  });
}

test('waits for the latest unsaved snapshot before replacing a document', async ({ page }) => {
  await pauseDirtyRecovery(page);
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  await expect.poll(() => readRecovery(page)).toBeDefined();
  await page.keyboard.press('b');
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect(page.locator('html')).toHaveAttribute('data-recovery-blocked', 'true');

  const confirm = page.waitForEvent('dialog').then((dialog) => dialog.accept());
  const replacement = { name: 'replacement.png', mimeType: 'image/png', buffer: readFileSync(cornerFull) };
  await Promise.all([page.locator('input[type=file]').setInputFiles(replacement), confirm]);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');

  await page.evaluate(() => window.dispatchEvent(new Event('resume-recovery')));
  await expect(page.locator('.editor-filename')).toHaveText('replacement.png');
});

test('canceling a new template during recovery keeps the active document', async ({ page }) => {
  await pauseDirtyRecovery(page);
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  await expect.poll(() => readRecovery(page)).toBeDefined();
  const cleanSnapshot = await readRecovery(page);
  await page.keyboard.press('b');
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect(page.locator('html')).toHaveAttribute('data-recovery-blocked', 'true');

  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('button', { name: 'New tileset…' }).click();
  const confirm = page.waitForEvent('dialog').then((dialog) => dialog.accept());
  await Promise.all([page.getByRole('button', { name: 'Create blank template' }).click(), confirm]);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('resume-recovery')));
  await expect.poll(async () => {
    const current = await readRecovery(page);
    return typeof current === 'string' && current !== cleanSnapshot;
  }).toBe(true);
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');
  await expect(atlas).toHaveJSProperty('width', 125);
});

test('keeps a document-specific recovery failure visible after another project writes', async ({ page }) => {
  await page.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage;
    let recoveryAttempts = 0;
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
      if (typeof message === 'object' && message !== null && 'entry' in message
        && typeof message.entry === 'object' && message.entry !== null && 'fileName' in message.entry
        && message.entry.fileName === 'corner-full.png') {
        recoveryAttempts++;
        const event = recoveryAttempts === 1 ? new ErrorEvent('error', { cancelable: true })
          : new MessageEvent('message', { data: { error: 'Browser storage is full.' } });
        queueMicrotask(() => this.dispatchEvent(event));
      } else {
        Reflect.apply(postMessage, this, [message, options]);
      }
    };
  });
  await page.goto('./');
  await openFile(page, cornerFull);
  const failure = page.getByText('Local recovery could not save corner-full.png. Browser storage is full.');
  await expect(failure).toBeVisible();

  const replacement = { name: 'replacement.png', mimeType: 'image/png', buffer: readFileSync(cornerFull) };
  await page.locator('input[type=file]').setInputFiles(replacement);
  await expect(page.locator('.editor-filename')).toHaveText('replacement.png');
  await expect.poll(() => readRecovery(page)).toContain('"fileName":"replacement.png"');
  await expect(failure).toBeVisible();
});

test('reports storage quota exhaustion and preserves the previous unsaved snapshot', async ({ page }) => {
  await page.route('**/project-recovery.worker-*.js', async (route) => {
    const response = await route.fetch();
    const injectQuotaFailure = `
      let dirtyWrites = 0;
      self.addEventListener('message', ({ data }) => { if (data.entry.dirty) dirtyWrites++; });
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (dirtyWrites > 1) throw new DOMException('Test storage quota', 'QuotaExceededError');
        return put.apply(this, args);
      };
    `;
    await route.fulfill({ response, body: injectQuotaFailure + await response.text() });
  });
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  await expect.poll(() => readRecovery(page)).toBeDefined();
  const unpainted = await readRecovery(page);
  await page.keyboard.press('b');
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect.poll(async () => (await readRecovery(page)) !== unpainted).toBe(true);
  const previous = await readRecovery(page);

  await atlas.click({ position: await pixelPosition(atlas, 3, 4) });
  await expect(page.getByText(/Local recovery could not save corner-full.png. Browser storage is full/)).toBeVisible();
  expect(await readRecovery(page)).toBe(previous);
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');
});

test('downloads the current stroke revision and can undo ensuing paint back to it', async ({ page }, testInfo) => {
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  const readout = page.locator('.pixel-readout');
  const fileName = page.locator('.editor-filename');
  await atlas.hover({ position: await pixelPosition(atlas, 3, 4) });
  const originalSecond = await readout.textContent();
  if (!originalSecond) throw new Error('The second pixel has no readout.');

  await page.keyboard.press('b');
  await atlas.hover({ position: await pixelPosition(atlas, 2, 4) });
  await page.mouse.down();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  await expect(fileName).toHaveText('corner-full.png');
  const firstPaint = await readout.textContent();
  if (!firstPaint) throw new Error('The painted pixel has no readout.');

  await atlas.hover({ position: await pixelPosition(atlas, 3, 4) });
  await page.mouse.up();
  await expect(fileName).toHaveText('corner-full.png · Unsaved');
  await expect(readout).not.toHaveText(originalSecond);
  await page.keyboard.press('Control+z');
  await expect(fileName).toHaveText('corner-full.png');
  await expect(readout).toHaveText(originalSecond);

  const projectPath = testInfo.outputPath('stroke.wang.json');
  await download.saveAs(projectPath);
  await page.reload();
  const reopened = await openFile(page, projectPath);
  await atlas.hover({ position: await pixelPosition(reopened, 2, 4) });
  await expect(readout).toHaveText(firstPaint);
  await atlas.hover({ position: await pixelPosition(reopened, 3, 4) });
  await expect(readout).toHaveText(originalSecond);
});

test('recovers an active stroke on page hide and commits later paint when the canvas closes', async ({ page }) => {
  await page.goto('./');
  const atlas = await openFile(page, cornerFull);
  await expect.poll(() => readRecovery(page)).toBeDefined();
  const unpainted = await readRecovery(page);
  await page.keyboard.press('b');
  await atlas.hover({ position: await pixelPosition(atlas, 2, 4) });
  await page.mouse.down();
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect.poll(async () => (await readRecovery(page)) !== unpainted).toBe(true);
  const partialStroke = await readRecovery(page);
  await atlas.hover({ position: await pixelPosition(atlas, 3, 4) });

  const workspace = page.getByRole('navigation', { name: 'Workspace' });
  await workspace.getByRole('button', { name: 'Map', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(atlas).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(async () => (await readRecovery(page)) !== partialStroke).toBe(true);

  await page.keyboard.press('Control+z');
  await expect(page.locator('.editor-filename')).toHaveText('corner-full.png');
});

test('remembers workspace docks and follows the system theme until overridden', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./');
  await openFile(page, cornerFull);
  const app = page.locator('.app');
  const tileBrowser = page.getByRole('complementary', { name: 'Tile browser' });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const background = () => app.evaluate((element) => getComputedStyle(element).backgroundColor);
  const light = await background();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(background).not.toBe(light);
  const dark = await background();

  await page.getByRole('button', { name: 'Tile browser', exact: true }).click();
  await expect(tileBrowser).toBeHidden();
  await expect(inspector).toBeVisible();
  await switchWorkspace(page, 'Map');
  await expect(inspector).toBeHidden();
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await expect(inspector).toBeVisible();
  await switchWorkspace(page, 'Atlas');
  await expect(tileBrowser).toBeHidden();

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('button', { name: /^light$/i }).click();
  await expect.poll(background).toBe(light);
  await page.reload();
  await openFile(page, cornerFull);
  await expect.poll(background).not.toBe(dark);
  await expect(tileBrowser).toBeHidden();
});

test('edits a connector and repairs the resulting atlas slot conflict', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('main').getByRole('button', { name: 'New tileset…' }).click();
  await page.getByRole('spinbutton', { name: 'Family 1', exact: true }).fill('2');
  await page.getByRole('spinbutton', { name: 'Variations X', exact: true }).fill('2');
  await page.getByRole('button', { name: 'Create blank template' }).click();
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  await expect(atlas).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Workspace' }).getByRole('button')).toHaveText(['Atlas', 'Map', 'Seams']);
  const originalCanvas = await atlas.elementHandle();
  if (!originalCanvas) throw new Error('Missing Atlas canvas');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const originalBounds = await atlas.boundingBox();
  await page.getByRole('button', { name: 'Layout settings' }).click();
  const overlay = page.getByRole('checkbox', { name: 'Target slots' });
  await overlay.check();
  await expect(overlay).toBeChecked();
  await overlay.press('Escape');
  expect(await atlas.boundingBox()).toEqual(originalBounds);
  await page.getByRole('button', { name: /^Connector a, family 1, label 0$/ }).click();
  await page.getByRole('button', { name: 'Set connector a to label 1' }).click();

  const issues = page.getByRole('button', { name: '2 layout issues' });
  await issues.click();
  const conflict = page.getByRole('button', { name: /Conflict · 2 tiles/ });
  await expect(conflict).toBeVisible();
  await page.locator('.editor-brand').click();
  await expect(conflict).toBeHidden();
  await issues.click();
  await conflict.click();
  await page.getByRole('combobox', { name: 'Move H0 to an empty slot' }).selectOption('H0');
  await expect(issues).toHaveCount(0);
  expect(await atlas.evaluate((canvas, original) => canvas === original, originalCanvas)).toBe(true);

  await page.keyboard.press('Escape');
  await atlas.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(issues).toBeVisible();
});

test('adds, reassigns and swaps tiles from the Atlas layout overlay', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('main').getByRole('button', { name: 'New tileset…' }).click();
  await page.getByRole('button', { name: 'Create blank template' }).click();
  const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
  const readout = page.locator('.pixel-readout');
  await expect(atlas).toHaveAttribute('width', '35');
  await page.getByRole('button', { name: 'Pencil', exact: true }).click();
  await atlas.click({ position: await pixelPosition(atlas, 2, 4) });
  await expect(readout).toHaveText('x 2, y 4 · RGBA 0, 0, 0, 255 · H0');

  await page.getByRole('button', { name: 'Layout settings' }).click();
  await page.getByRole('spinbutton', { name: 'Variations X', exact: true }).fill('2');
  await page.getByRole('button', { name: 'Update target layout' }).click();
  await page.getByRole('button', { name: 'Layout settings' }).click();
  await page.getByRole('checkbox', { name: 'Target slots' }).check();
  await page.getByRole('button', { name: 'Inspect', exact: true }).click();
  await expect(atlas).toHaveAttribute('width', '35');
  const bounds = await atlas.boundingBox();
  if (!bounds) throw new Error('Missing Atlas bounds');
  const point = await pixelPosition(atlas, 37, 4);
  await page.mouse.click(bounds.x + point.x, bounds.y + point.y);
  const empty = page.getByRole('region', { name: 'Empty atlas slot' });
  await expect(empty).toBeVisible();
  await expect(readout).toHaveText('x 37, y 4 · RGBA 0, 0, 0, 0');
  await switchWorkspace(page, 'Map');
  await switchWorkspace(page, 'Atlas');
  await expect(empty).toBeVisible();
  await empty.getByRole('button', { name: 'Fill empty slots and rebuild' }).click();
  await expect(atlas).toHaveAttribute('width', '70');
  await expect(page.getByRole('heading', { name: 'Tile H0', exact: true })).toBeVisible();

  await page.getByText('Tile actions', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Variant X', exact: true }).selectOption('1');
  await expect(page.getByRole('button', { name: '2 layout issues' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name: 'Atlas', exact: true }).focus();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('combobox', { name: 'Variant X', exact: true })).toHaveValue('0');

  await page.getByRole('combobox', { name: 'Swap artwork with', exact: true }).selectOption('tile-0');
  await atlas.hover({ position: await pixelPosition(atlas, 2, 4) });
  await expect(readout).toHaveText('x 2, y 4 · RGBA 0, 0, 0, 0 · H0');
  await atlas.hover({ position: await pixelPosition(atlas, 37, 4) });
  await expect(readout).toHaveText('x 37, y 4 · RGBA 0, 0, 0, 255 · tile-0');
});
