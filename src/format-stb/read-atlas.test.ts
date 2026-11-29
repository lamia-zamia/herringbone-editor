import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expectTilesetMatchesReport, type ExtractorReport } from '../../tests/reference-report';
import { enumerateSlots } from './layout';
import { importAtlasPng, readAtlas } from './read-atlas';

const atlasDirectory = new URL('../../tests/fixtures/atlas/', import.meta.url);
const pngDirectory = new URL('../../tests/fixtures/png/', import.meta.url);

type FixtureReport = ExtractorReport | { file: string; rejected: string; expectedCode: string };

describe('importAtlasPng matches the reference extractor on synthetic atlases', () => {
  for (const reportName of readdirSync(atlasDirectory).filter((name) => name.endsWith('.json'))) {
    it(reportName, () => {
      const report: FixtureReport = JSON.parse(readFileSync(new URL(reportName, atlasDirectory), 'utf8'));
      const result = importAtlasPng(readFileSync(new URL(report.file, atlasDirectory)));
      const codes = result.diagnostics.map((diagnostic) => diagnostic.code);
      if ('rejected' in report) {
        expect(result.tileset).toBeNull();
        expect(codes).toContain(report.expectedCode);
        return;
      }
      if (!result.tileset) {
        throw new Error(`rejected: ${JSON.stringify(result.diagnostics)}`);
      }
      expectTilesetMatchesReport(result.tileset, report);
      const padded = report.image_size.join() !== report.minimum_size.join();
      expect(codes.includes('layout.padding')).toBe(padded);
    });
  }
});

describe('importAtlasPng rejects unusable input with a diagnostic', () => {
  it('reports a PNG decode failure', () => {
    const result = importAtlasPng(readFileSync(new URL('truncated.png', pngDirectory)));
    expect(result.tileset).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['png.unreadable']);
  });

  it('reports an image too narrow for the header', () => {
    const result = readAtlas({ width: 2, height: 1, pixels: new Uint8Array(8) });
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['header.missing']);
  });

  it.each([
    [8193, 1, 'png.resource-limit'],
    [8192, 2049, 'png.resource-limit'],
    [0, 1, 'png.unreadable'],
  ])('checks %i×%i dimensions without image data', (width, height, code) => {
    const header = Uint8Array.from(readFileSync(new URL('rgba8.png', pngDirectory)).subarray(0, 33));
    const view = new DataView(header.buffer);
    view.setUint32(16, width);
    view.setUint32(20, height);
    const result = importAtlasPng(header);
    expect(result.tileset).toBeNull();
    expect(result.diagnostics).toMatchObject([{ code, message: expect.stringMatching(/dimensions must be positive|limits are/) }]);
  });

  it('rejects a decoded atlas when the dimensions and pixel buffer disagree', () => {
    const result = readAtlas({ width: 10, height: 20, pixels: new Uint8Array(400) });
    expect(result.diagnostics).toMatchObject([{ code: 'image.invalid-size' }]);
  });

  it('rejects a layout over the slot budget even when it fits the image', () => {
    const width = 320;
    const height = 900;
    const pixels = new Uint8Array(width * height * 4);
    // STB header for corner counts 2/1/1/1, variants 64×32, short side 1.
    pixels.set([0x47, 0x41, 0x4b, 255, 0x33, 0x9c, 0xa4, 255, 0x6f, 0x36, 0x02, 255], (width - 3) * 4);
    const result = readAtlas({ width, height, pixels });
    expect(result.tileset).toBeNull();
    expect(result.diagnostics).toMatchObject([{ code: 'layout.slot-limit', message: expect.stringContaining('12288') }]);
  });
});

describe('enumerateSlots validates public inputs before entering label loops', () => {
  const config = { mode: 'corner', shortSide: 1, labelCounts: [1, 1, 1, 1], variantsX: 1, variantsY: 1 } as const;

  it('rejects zero label counts', () => {
    expect(() => enumerateSlots({ ...config, labelCounts: [0, 1, 1, 1] })).toThrow('Family 0 has 0 labels');
  });

  it('rejects layouts above the slot budget', () => {
    expect(() => enumerateSlots({ ...config, labelCounts: [2, 1, 1, 1], variantsX: 64, variantsY: 32 })).toThrow('8192-slot limit');
  });
});
