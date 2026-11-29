import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Tileset } from '../core/tileset';
import { importAtlasPng } from '../format-stb/read-atlas';
import { decodePng } from '../png/decode-png';
import { generateMap } from './generate-map';
import { mulberry32 } from './random';
import { renderMap } from './render-map';

interface ReferenceCases {
  templates: { file: string; maps: { seed: number; width: number; height: number; file: string }[] }[];
}

const directory = new URL('../../tests/fixtures/generation/', import.meta.url);
const cases: ReferenceCases = JSON.parse(readFileSync(new URL('cases.json', directory), 'utf8'));

/** The flat colours tests/fixtures/generation/stb_reference.c gives each tile: R = 1 for H, 2 for V; G, B = index. */
function nameTiles(tileset: Tileset): Tileset {
  const nextIndex = { H: 0, V: 0 };
  const tiles = tileset.tiles.map((tile) => {
    const index = nextIndex[tile.orientation]++;
    const pixels = new Uint8Array(tile.pixels.width * tile.pixels.height * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      pixels.set([tile.orientation === 'H' ? 1 : 2, index >> 8, index & 255, 255], offset);
    }
    return { ...tile, pixels: { ...tile.pixels, pixels } };
  });
  return { ...tileset, tiles };
}

describe('generateMap matches compiled upstream STB v0.7 given the same random stream', () => {
  for (const template of cases.templates) {
    for (const map of template.maps) {
      it(`${template.file} seed ${map.seed}, ${map.width}×${map.height}`, () => {
        const { tileset } = importAtlasPng(readFileSync(new URL(template.file, directory)));
        if (!tileset) {
          throw new Error(`${template.file} did not import`);
        }
        const named = nameTiles(tileset);
        const { placements, diagnostics } = generateMap(named, map, mulberry32(map.seed));
        expect(diagnostics).toEqual([]);
        const actual = renderMap(named, placements, map);
        const expected = decodePng(readFileSync(new URL(map.file, directory)));
        let mismatchedPixels = 0;
        let firstMismatch: string | null = null;
        for (let pixel = 0; pixel < map.width * map.height; pixel++) {
          const actualRgb = actual.pixels.subarray(pixel * 4, pixel * 4 + 3).join(',');
          const expectedRgb = expected.pixels.subarray(pixel * 4, pixel * 4 + 3).join(',');
          if (actualRgb !== expectedRgb) {
            mismatchedPixels++;
            firstMismatch ??= `pixel (${pixel % map.width}, ${Math.floor(pixel / map.width)}): ${actualRgb}, upstream ${expectedRgb}`;
          }
        }
        expect({ mismatchedPixels, firstMismatch }).toEqual({ mismatchedPixels: 0, firstMismatch: null });
      });
    }
  }
});
