import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { createServer } from 'vite';

const cornerFull = fileURLToPath(new URL('../fixtures/atlas/corner-full.png', import.meta.url));
const edgeFull = fileURLToPath(new URL('../fixtures/atlas/edge-full.png', import.meta.url));

test('keeps the editor and PNG export available when an extension writer throws', async ({ page }) => {
  const server = await createServer({ logLevel: 'warn', server: { host: '127.0.0.1', port: 0, hmr: false } });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Test editor did not bind a TCP port.');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${address.port}${server.config.base}tests/fixtures/extension-failure/`);
    await page.locator('input[type=file]').setInputFiles(cornerFull);
    const atlas = page.getByRole('img', { name: 'Tileset atlas artwork' });
    const fileMenu = page.getByRole('button', { name: 'File', exact: true });
    const saveProject = page.getByRole('button', { name: 'Save project…' });
    await expect(atlas).toBeVisible();
    await fileMenu.click();
    await expect(saveProject).toBeEnabled();
    await fileMenu.click();

    await page.getByRole('button', { name: 'Tools and overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Break tool' }).click();
    const zoom = await atlas.evaluate((canvas: HTMLCanvasElement) => canvas.getBoundingClientRect().width / canvas.width);
    const position = { x: 2.5 * zoom, y: 4.5 * zoom };
    await atlas.click({ position });
    await expect(page.getByText('Extension failing-extension tool "Break tool" failed.', { exact: false })).toHaveCount(1);
    await expect(page.locator('.editor-filename')).toHaveText('corner-full.png');

    await page.getByRole('button', { name: 'Tools and overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Break estimate' }).click();
    await atlas.click({ position });
    await page.getByRole('contentinfo').locator('summary').click();
    await expect(page.getByText('must estimate its state size as a nonnegative integer.', { exact: false })).toBeVisible();
    await expect(page.locator('.editor-filename')).toHaveText('corner-full.png');

    await page.getByRole('button', { name: 'Tools and overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Exceed budget' }).click();
    await atlas.click({ position });
    await expect(page.getByText('This extension edit exceeds the undo history budget.', { exact: false })).toBeVisible();
    await expect(page.locator('.editor-filename')).toHaveText('corner-full.png');

    await page.getByRole('button', { name: 'Tools and overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Break writer' }).click();
    await atlas.click({ position });

    const failure = page.getByText('Extension failing-extension writer failed. Error: Test writer failed', { exact: false });
    await expect(failure).toBeVisible();
    await expect(atlas).toBeVisible();
    await fileMenu.click();
    await expect(saveProject).toBeDisabled();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PNG…' }).click()]);
    expect(download.suggestedFilename()).toBe('corner-full-edited.png');

    await page.keyboard.press('Control+z');
    await expect(failure).toHaveCount(0);
    await fileMenu.click();
    await expect(saveProject).toBeEnabled();
    await fileMenu.click();

    await atlas.click({ position });
    await expect(failure).toBeVisible();
    const prompts: string[] = [];
    let discard = false;
    page.on('dialog', async (dialog) => {
      const message = dialog.message();
      prompts.push(message);
      if (message.startsWith('An extension error') && !discard) await dialog.dismiss();
      else await dialog.accept();
    });

    const upload = page.locator('input[type=file]');
    await upload.setInputFiles(edgeFull);
    await expect.poll(() => prompts).toEqual([
      'You have unsaved changes to corner-full.png. Replace this document?',
      'An extension error prevents recovery for corner-full.png. Discard its unsaved changes and open the replacement?',
    ]);
    await expect(failure).toBeVisible();
    await expect(page.locator('.editor-filename')).toHaveText('corner-full.png · Unsaved');

    discard = true;
    await upload.setInputFiles(edgeFull);
    await expect(page.locator('.editor-filename')).toHaveText('edge-full.png');
    expect(prompts).toHaveLength(4);
    await expect(failure).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await server.close();
  }
});
