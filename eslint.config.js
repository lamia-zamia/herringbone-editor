import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const reactModules = ['react', 'react/*', 'react-dom', 'react-dom/*'];

// Layer boundaries from docs/architecture.md: each pure layer lists what it may not import.
const forbiddenImportsByLayer = {
  'src/core/**': ['**/png/**', '**/format-stb/**', '**/generator/**', '**/app/**', ...reactModules],
  'src/png/**': ['**/format-stb/**', '**/generator/**', '**/app/**', ...reactModules],
  'src/format-stb/**': ['**/generator/**', '**/app/**', ...reactModules],
  'src/generator/**': ['**/png/**', '**/format-stb/**', '**/app/**', ...reactModules],
  'src/extension-api/**': ['**/png/**', '**/format-stb/**', '**/generator/**', '**/app/**', ...reactModules],
  // Examples stand in for downstream extensions: public entry points only (docs/extension-api.md).
  'examples/**': ['**/app/**', '!**/app/mount-editor', ...reactModules],
};

export default defineConfig(
  globalIgnores(['dist', 'node_modules', 'test-results']),
  js.configs.recommended,
  tseslint.configs.strict,
  {
    files: ['src/app/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  Object.entries(forbiddenImportsByLayer).map(([files, group]) => ({
    files: [files],
    // Tests may build fixtures through any layer, as tsconfig.pure.json also excludes them.
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group, message: 'Layer boundary, see docs/architecture.md.' }] }],
    },
  })),
);
