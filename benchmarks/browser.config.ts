import { defineConfig } from '@playwright/test';

const port = 4193;
const baseURL = `http://localhost:${port}/herringbone-editor/`;

export default defineConfig({
  testDir: '.',
  testMatch: 'browser.bench.ts',
  workers: 1,
  reporter: 'line',
  timeout: 240_000,
  use: {
    browserName: 'chromium',
    baseURL,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    launchOptions: { args: ['--enable-precise-memory-info'] },
  },
  webServer: {
    cwd: process.env.HERRINGBONE_BROWSER_BUILD_ROOT ?? '..',
    command: `npm run preview -- --port ${port} --strictPort`,
    url: baseURL,
  },
});
