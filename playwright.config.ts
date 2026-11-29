import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://localhost:4173/herringbone-editor/';

// Runs against the production build at its Pages base path; `npm run test:e2e` builds first.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: Boolean(process.env.CI),
  use: { ...devices['Desktop Chrome'], baseURL },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: baseURL,
  },
});
