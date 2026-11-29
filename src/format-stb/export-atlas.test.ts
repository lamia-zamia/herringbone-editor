import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RgbaImage } from '../core/rgba-image';
import { exportAtlasPng } from './export-atlas';
import { importAtlasPng } from './read-atlas';

const atlasDirectory = new URL('../../tests/fixtures/atlas/', import.meta.url);
const transparentPixel = [233, 79, 111, 0];
const translucentPixel = [13, 72, 151, 101];

// Pillow RGBA hashes, with edits positioned using the reference extractor's fixture reports.
const fixtures = [
  {
    file: 'corner-full.png',
    original: '9d3d3fb333aba78cab7d05f13966c980951cb285f18c9c69970f51b0cd3e9039',
    edited: 'a87648a9ab5876e8ffcb0d75c9efb7b49d29da7a3798d97ef9a7e28096c4c81f',
  },
  {
    file: 'edge-full.png',
    original: 'fa9ff253fc3610246a942fd2f9efd03cbd271c4dd9c9a645d08bb383ca9e07a4',
    edited: '451997793023dc0f72f0da621b3c383ffb3b84675449829d54618285ed0fe156',
  },
  {
    file: 'corner-transparent.png',
    original: '7c636681bfb96e4aadbcb49c9c2235a38583486d9cd34cfca39ceb4166964df8',
    edited: '7678e372085989f5d2e87e9bb6a7e0832c2d70d680c40af7eff517825bb452b8',
  },
];

function importTileset(bytes: Uint8Array) {
  const { tileset, diagnostics } = importAtlasPng(bytes);
  if (!tileset) {
    throw new Error(JSON.stringify(diagnostics));
  }
  return tileset;
}

const sampleHash = (image: RgbaImage) => createHash('sha256').update(image.pixels).digest('hex');

describe('exportAtlasPng', () => {
  it.each(fixtures)('preserves the unchanged layout and exact samples of $file', ({ file, original, edited }) => {
    const tileset = importTileset(readFileSync(new URL(file, atlasDirectory)));
    const horizontal = tileset.tiles[0];
    const vertical = tileset.tiles[tileset.tiles.length - 1];
    assert(horizontal && vertical);
    const firstPixels = horizontal.pixels.pixels.slice();
    const lastPixels = vertical.pixels.pixels.slice();
    firstPixels.set(transparentPixel);
    lastPixels.set(translucentPixel, lastPixels.length - 4);

    const artwork = new Map([
      [horizontal.id, { ...horizontal.pixels, pixels: firstPixels }],
      [vertical.id, { ...vertical.pixels, pixels: lastPixels }],
    ]);
    const roundTrip = importTileset(exportAtlasPng(tileset, artwork));

    expect(sampleHash(roundTrip.sourceAtlas)).toBe(edited);
    expect(roundTrip.config).toEqual(tileset.config);
    expect(roundTrip.tiles.map(({ pixels, ...layout }) => ({ ...layout, size: [pixels.width, pixels.height] })))
      .toEqual(tileset.tiles.map(({ pixels, ...layout }) => ({ ...layout, size: [pixels.width, pixels.height] })));
    expect(roundTrip.tiles[0]?.pixels.pixels).toEqual(firstPixels);
    expect(roundTrip.tiles.at(-1)?.pixels.pixels).toEqual(lastPixels);
    expect(sampleHash(tileset.sourceAtlas)).toBe(original);
    expect(sampleHash(importTileset(exportAtlasPng(tileset, new Map())).sourceAtlas)).toBe(original);
  });

  it('rejects artwork that has no matching source rectangle', () => {
    const tileset = importTileset(readFileSync(new URL('corner-transparent.png', atlasDirectory)));
    const tile = tileset.tiles[0];
    assert(tile);
    expect(() => exportAtlasPng(tileset, new Map([['unknown', tile.pixels]]))).toThrow('does not fit');
    expect(() => exportAtlasPng(tileset, new Map([[tile.id, { ...tile.pixels, height: 1 }]]))).toThrow('does not fit');
  });

  it('rejects replacements that could overwrite a header or misidentify a tile', () => {
    const tileset = importTileset(readFileSync(new URL('corner-transparent.png', atlasDirectory)));
    const [tile, second, ...rest] = tileset.tiles;
    assert(tile && second);
    const forged = { ...tile, atlasBounds: { ...tile.atlasBounds, y: 0 } };
    expect(() => exportAtlasPng({ ...tileset, tiles: [forged, second, ...rest] }, new Map([[tile.id, tile.pixels]])))
      .toThrow('atlas slot bounds');
    expect(() => exportAtlasPng({ ...tileset, tiles: [tile, { ...second, id: tile.id }, ...rest] }, new Map()))
      .toThrow('unique IDs');
  });
});
