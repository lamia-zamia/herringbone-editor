import { describe, expect, it } from 'vitest';
import { compatibleSlots } from './connectors';
import type { Tile, TileLabels, Tileset } from './tileset';

const blank = { width: 1, height: 1, pixels: new Uint8Array(4) };
const tile = (id: string, orientation: 'H' | 'V', labels: TileLabels): Tile => ({
  id,
  orientation,
  labels,
  variantX: 0,
  variantY: 0,
  pixels: blank,
  atlasBounds: { x: 0, y: 0, width: 1, height: 1 },
});

// Corner families: H [1,2,3,0,1,2], V [0,3,2,1,0,3].
const horizontal = tile('H0', 'H', [1, 1, 0, 0, 1, 0]);
const vertical = tile('V0', 'V', [1, 0, 0, 1, 0, 1]);
const tileset: Tileset = {
  config: { mode: 'corner', shortSide: 1, labelCounts: [2, 2, 2, 2], variantsX: 1, variantsY: 1 },
  tiles: [horizontal, vertical],
  sourceAtlas: blank,
};

describe('compatibleSlots', () => {
  it('matches family and label on any tile, including the same tile, but not the slot itself', () => {
    // H.e is family 1, label 1. H.a and V.d are family 1, label 1.
    expect(compatibleSlots(tileset, horizontal, 4)).toEqual([
      { tile: horizontal, slot: 0 },
      { tile: vertical, slot: 3 },
    ]);
  });

  it('ignores equal labels in a different family', () => {
    // H.b is family 2, label 1. V.f has label 1 but family 3; H.f and V.c are family 2 with label 0.
    expect(compatibleSlots(tileset, horizontal, 1)).toEqual([]);
  });

  it('recognises the same tile when its object was copied', () => {
    expect(compatibleSlots(tileset, { ...horizontal }, 4)).toEqual([
      { tile: horizontal, slot: 0 },
      { tile: vertical, slot: 3 },
    ]);
  });
});
