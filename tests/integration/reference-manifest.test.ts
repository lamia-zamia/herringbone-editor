import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, it } from 'vitest';
import { importAtlasPng } from '../../src/format-stb/read-atlas';
import { expectTilesetMatchesReport, type ExtractorReport } from '../reference-report';

const manifestPath = process.env.HERRINGBONE_REFERENCE_MANIFEST;

describe('importAtlasPng matches the local reference manifest', () => {
  if (!manifestPath) {
    it.skip('set HERRINGBONE_REFERENCE_MANIFEST in .env.local to run', () => {});
    return;
  }
  const manifest: { templates: ExtractorReport[] } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const report of manifest.templates) {
    it(basename(report.file.replaceAll('\\', '/')), () => {
      const result = importAtlasPng(readFileSync(report.file));
      if (!result.tileset) {
        throw new Error(`rejected: ${JSON.stringify(result.diagnostics)}`);
      }
      expectTilesetMatchesReport(result.tileset, report);
    });
  }
});
