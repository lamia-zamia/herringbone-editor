import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/herringbone-editor/',
  plugins: [react()],
  test: {
    // Paths to local-only reference data (docs/testing.md).
    env: loadEnv('test', process.cwd(), 'HERRINGBONE_'),
  },
});
