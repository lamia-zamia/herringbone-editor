import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const dependencyNotices = 'third-party-licenses.txt';

export default defineConfig({
  base: '/herringbone-editor/',
  plugins: [react(), {
    name: 'editor-license-notices',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync(new URL('./LICENSE', import.meta.url)) });
        const notices = bundle[dependencyNotices];
        if (notices?.type !== 'asset' || typeof notices.source !== 'string') throw new Error('Vite did not generate the dependency notices.');

        // The module-preload polyfill is virtual and is absent from Vite's package inventory.
        const viteLicense = new URL('./LICENSE.md', import.meta.resolve('vite/package.json'));
        const [viteCore = ''] = readFileSync(viteLicense, 'utf8').split('\n# Licenses of bundled dependencies', 1);
        const pakoZlib = readFileSync(new URL('./notices/pako-zlib.txt', import.meta.url), 'utf8');
        notices.source += '\n\n## Pako zlib notice\n\n' + pakoZlib.trim()
          + '\n\n## Vite module-preload polyfill\n\n' + viteCore.trim()
          + '\n\n## STB Herringbone Wang Tile Generator v0.7\n\n'
          + 'The atlas layout and map traversal follow Sean Barrett’s public-domain generator (2014).\n'
          + 'https://github.com/nothings/stb/blob/master/stb_herringbone_wang_tile.h\n';
      },
    },
  }],
  build: { license: { fileName: dependencyNotices } },
  test: {
    // Paths to local-only reference data (docs/testing.md).
    env: loadEnv('test', process.cwd(), 'HERRINGBONE_'),
  },
});
