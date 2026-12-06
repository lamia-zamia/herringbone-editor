import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { latticeOrientationAt } from '../core/neighbours';
import { latticePointKey, placedTiles, slotPointKeys, type Placement } from '../core/placement';
import type { ConnectorMode, Orientation, Tile, Tileset, TilesetConfig } from '../core/tileset';
import { validatePlacements } from '../core/validate-placements';
import { importAtlasPng } from '../format-stb/read-atlas';
import { generateMap, type MapSize } from './generate-map';
import { mulberry32 } from './random';
import { renderMap } from './render-map';
import { syntheticTileset } from '../../tests/synthetic-tileset';

function fixtureTileset(name: string): Tileset {
  const { tileset } = importAtlasPng(readFileSync(new URL(`../../tests/fixtures/atlas/${name}`, import.meta.url)));
  if (!tileset) {
    throw new Error(`${name} did not import`);
  }
  return tileset;
}

type PixelVisitor = (tile: Tile, placement: Placement, x: number, y: number) => void;

/** Visits every map pixel a placement covers: H tiles are 2n × n, V tiles n × 2n. */
function forEachCoveredPixel(set: Tileset, placements: readonly Placement[], size: MapSize, visit: PixelVisitor) {
  const n = set.config.shortSide;
  const tiles = placedTiles(set, placements);
  for (const { tile, x: placementX, y: placementY } of tiles) {
    const placement = { tileId: tile.id, x: placementX, y: placementY };
    const [width, height] = tile.orientation === 'H' ? [2 * n, n] : [n, 2 * n];
    for (let y = Math.max(0, placement.y * n); y < Math.min(size.height, placement.y * n + height); y++) {
      for (let x = Math.max(0, placement.x * n); x < Math.min(size.width, placement.x * n + width); x++) {
        visit(tile, placement, x, y);
      }
    }
  }
}

/** The distinct per-pixel coverage counts over the whole map. */
function coverageCounts(set: Tileset, placements: readonly Placement[], size: MapSize): Set<number> {
  const counts = new DataView(new ArrayBuffer(size.width * size.height));
  forEachCoveredPixel(set, placements, size, (_tile, _placement, x, y) => {
    const pixel = y * size.width + x;
    counts.setUint8(pixel, counts.getUint8(pixel) + 1);
  });
  return new Set(new Uint8Array(counts.buffer));
}

const cornerConfig: TilesetConfig = { mode: 'corner', shortSide: 4, labelCounts: [1, 2, 3, 4], variantsX: 2, variantsY: 1 };
const edgeConfig: TilesetConfig = { mode: 'edge', shortSide: 4, labelCounts: [1, 2, 3, 2, 1, 3], variantsX: 1, variantsY: 2 };
const SIZES: MapSize[] = [
  { width: 1, height: 1 },
  { width: 4, height: 4 },
  { width: 23, height: 17 },
  { width: 64, height: 48 },
];

describe('generateMap on complete tilesets with distinct family counts', () => {
  for (const config of [cornerConfig, edgeConfig]) {
    const set = syntheticTileset(config);
    for (const size of SIZES) {
      for (const seed of [0, 1, 0xdeadbeef]) {
        it(`${config.mode} ${size.width}×${size.height} seed ${seed}: covers every pixel once, stays on the lattice and every contact matches`, () => {
          const { placements, diagnostics } = generateMap(set, size, mulberry32(seed));
          expect(diagnostics).toEqual([]);
          const tiles = placedTiles(set, placements);
          expect(tiles.filter(({ tile, x, y }) => latticeOrientationAt(x, y) !== tile.orientation)).toEqual([]);
          expect(validatePlacements(set, placements)).toEqual([]);
          expect(coverageCounts(set, placements, size)).toEqual(new Set([1]));
        });
      }
    }
  }
});

describe('generateMap determinism', () => {
  const set = syntheticTileset(cornerConfig);
  const size = { width: 64, height: 48 };

  it('repeats placements for the same seed', () => {
    expect(generateMap(set, size, mulberry32(7))).toEqual(generateMap(set, size, mulberry32(7)));
  });

  it('changes placements for a different seed', () => {
    expect(generateMap(set, size, mulberry32(7)).placements).not.toEqual(generateMap(set, size, mulberry32(8)).placements);
  });

  it('selects in supplied orientation order and draws once per chosen placement', () => {
    const config: TilesetConfig = { mode: 'edge', shortSide: 4, labelCounts: [1, 1, 1, 1, 1, 1], variantsX: 2, variantsY: 1 };
    const [horizontalFirst, horizontalSecond, verticalFirst, verticalSecond] = syntheticTileset(config).tiles;
    assert(horizontalFirst && horizontalSecond && verticalFirst && verticalSecond);
    const tiles = [verticalSecond, horizontalSecond, horizontalFirst, verticalFirst];
    const draws = [0, 1, 1, 0, 0];
    let consumed = 0;
    const result = generateMap({ config, tiles }, { width: 13, height: 5 }, () => {
      const draw = draws[consumed++];
      assert(draw !== undefined);
      return draw;
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.placements).toEqual([
      { tileId: 'V1', x: 2, y: -1 },
      { tileId: 'H0', x: 0, y: 0 },
      { tileId: 'V0', x: 3, y: 0 },
      { tileId: 'V1', x: 0, y: 1 },
      { tileId: 'H1', x: 1, y: 1 },
    ]);
    expect(consumed).toBe(draws.length);
  });
});

describe('generateMap at the padded lattice boundaries', () => {
  const configs: TilesetConfig[] = [
    { ...cornerConfig, shortSide: 1, labelCounts: [1, 1, 1, 1] },
    { ...edgeConfig, shortSide: 1, labelCounts: [1, 1, 1, 1, 1, 1] },
  ];

  for (const config of configs) {
    const set = syntheticTileset(config);
    for (const size of [{ width: 8192, height: 3 }, { width: 3, height: 8192 }]) {
      it(`${config.mode} ${size.width}×${size.height} preserves coverage and RNG consumption`, () => {
        let draws = 0;
        const { placements, diagnostics } = generateMap(set, size, () => {
          draws++;
          return Number.MAX_SAFE_INTEGER;
        });
        const initialDraws = config.mode === 'corner' ? (size.width + 6) * (size.height + 6) : 0;
        expect(diagnostics).toEqual([]);
        expect(validatePlacements(set, placements)).toEqual([]);
        expect(coverageCounts(set, placements, size)).toEqual(new Set([1]));
        expect(draws).toBe(initialDraws + placements.length);
      });
    }
  }
});

describe('generateMap on incomplete tilesets', () => {
  const size = { width: 64, height: 48 };

  it('stops with a diagnostic at the first spot no tile fits, keeping valid placements so far', () => {
    const complete = syntheticTileset(cornerConfig);
    const set = { ...complete, tiles: complete.tiles.filter((tile) => !(tile.orientation === 'H' && tile.labels[1] === 2)) };
    const { placements, diagnostics } = generateMap(set, size, mulberry32(3));
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['generation.no-matching-tile']);
    expect(diagnostics[0]?.message).toMatch(/^No H tile has a=\d b=2 /);
    expect(placements.length).toBeGreaterThan(0);
    expect(validatePlacements(set, placements)).toEqual([]);
    expect(coverageCounts(set, placements, size).has(2)).toBe(false);
  });

  it('fails on the first vertical spot when there are no vertical tiles', () => {
    const complete = syntheticTileset(edgeConfig);
    const set = { ...complete, tiles: complete.tiles.filter((tile) => tile.orientation === 'H') };
    const { diagnostics } = generateMap(set, size, mulberry32(3));
    expect(diagnostics[0]?.message).toBe('No V tile has a=any b=any c=any d=any e=any f=any, needed at pixel (8, -4). Generation stopped there.');
  });
});

describe('generateMap rejects malformed public inputs before choosing tiles', () => {
  const set = syntheticTileset(edgeConfig);
  const noRandomDraw = () => { throw new Error('Invalid input reached generation'); };

  it.each([0, -1, 0.5, Infinity])('rejects short side %s', (shortSide) => {
    const result = generateMap({ ...set, config: { ...edgeConfig, shortSide } }, { width: 20, height: 20 }, noRandomDraw);
    expect(result.placements).toEqual([]);
    expect(result.diagnostics).toMatchObject([{ code: 'generation.invalid-config' }]);
  });

  it.each([
    [{ width: Infinity, height: 20 }, 'generation.invalid-size'],
    [{ width: 4000, height: 4000 }, 'generation.size-limit'],
  ])('rejects map size %j as %s', (size, code) => {
    const result = generateMap(set, size, noRandomDraw);
    expect(result.placements).toEqual([]);
    expect(result.diagnostics).toMatchObject([{ code }]);
  });

  it('rejects invalid labels on a supplied tile', () => {
    const [tile, ...remaining] = set.tiles;
    assert(tile);
    const result: unknown = Reflect.apply(generateMap, undefined, [
      { ...set, tiles: [{ ...tile, labels: [] }, ...remaining] }, { width: 20, height: 20 }, noRandomDraw,
    ]);
    expect(result).toMatchObject({ placements: [], diagnostics: [{ code: 'generation.invalid-tile' }] });
  });

  it.each([NaN, -1, 0.5, Infinity])('reports malformed random draw %s', (value) => {
    const result = generateMap(set, { width: 20, height: 20 }, () => value);
    expect(result.placements).toEqual([]);
    expect(result.diagnostics).toMatchObject([{ code: 'generation.invalid-random-source' }]);
  });
});

// Cells read by stbhw_generate_image for the tiles at traversal step (i, j), transcribed from the upstream source:
// [field, row offset, column offset] per slot a…f. Upstream places H at column i and V at column i+3, both at row j.
const STB_CELLS: Record<ConnectorMode, Record<Orientation, [string, number, number][]>> = {
  corner: {
    H: [['c', 2, 2], ['c', 2, 3], ['c', 2, 4], ['c', 3, 2], ['c', 3, 3], ['c', 3, 4]],
    V: [['c', 2, 5], ['c', 3, 5], ['c', 4, 5], ['c', 2, 6], ['c', 3, 6], ['c', 4, 6]],
  },
  edge: {
    H: [['h', 2, 2], ['h', 2, 3], ['v', 2, 2], ['v', 2, 4], ['h', 3, 2], ['h', 3, 3]],
    V: [['h', 2, 5], ['v', 2, 5], ['v', 2, 6], ['v', 3, 5], ['v', 3, 6], ['h', 4, 5]],
  },
};

describe('lattice keys address the same cells as STB', () => {
  // One mapping for all 24 cells: c[Y][X] is vertex (X-2, Y-2); h and v are the unit edges starting there.
  const cellPoint = (field: string, row: number, column: number) =>
    latticePointKey(column - 2 + (field === 'h' ? 0.5 : 0), row - 2 + (field === 'v' ? 0.5 : 0));

  for (const mode of ['corner', 'edge'] as const) {
    it(mode, () => {
      for (const [i, j] of [[0, 0], [-3, -1], [5, 2]] as const) {
        for (const orientation of ['H', 'V'] as const) {
          const originX = orientation === 'H' ? i : i + 3;
          expect(slotPointKeys(mode, orientation, originX, j)).toEqual(
            STB_CELLS[mode][orientation].map(([field, row, column]) => cellPoint(field, j + row, i + column)),
          );
        }
      }
    });
  }
});

describe('renderMap', () => {
  it('rejects an oversized image, malformed placements and invalid tile artwork', () => {
    const set = syntheticTileset(cornerConfig);
    expect(() => renderMap(set, [], { width: 8192, height: 4096 })).toThrow('image budget');
    expect(() => renderMap(set, [{ tileId: 'H0', x: 0.5, y: 0 }], { width: 50, height: 37 })).toThrow('integer lattice');
    const [tile, ...rest] = set.tiles;
    assert(tile);
    const invalid = { ...set, tiles: [{ ...tile, pixels: { ...tile.pixels, width: 1 } }, ...rest] };
    expect(() => renderMap(invalid, [{ tileId: tile.id, x: 0, y: 0 }], { width: 50, height: 37 })).toThrow('does not match');
  });
  for (const name of ['corner-full.png', 'edge-full.png']) {
    it(`${name}: every map pixel is the covering tile's sample`, () => {
      const set = fixtureTileset(name);
      const size = { width: 50, height: 37 };
      const { placements } = generateMap(set, size, mulberry32(11));
      const image = renderMap(set, placements, size);
      const n = set.config.shortSide;
      let mismatches = 0;
      forEachCoveredPixel(set, placements, size, (tile, placement, x, y) => {
        const sourceOffset = ((y - placement.y * n) * tile.pixels.width + x - placement.x * n) * 4;
        for (let channel = 0; channel < 4; channel++) {
          if (image.pixels[(y * size.width + x) * 4 + channel] !== tile.pixels.pixels[sourceOffset + channel]) {
            mismatches++;
          }
        }
      });
      expect(mismatches).toBe(0);
    });
  }
});
