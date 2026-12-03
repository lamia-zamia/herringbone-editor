import { expect, it } from 'vitest';
import type { Tile } from '../core/tileset';
import { previewSource } from './artwork-preview-source';

it('reports edits in each visible placement, including clipped tiles and undo', () => {
  const atlasBounds = { x: 0, y: 0, width: 4, height: 2 };
  const tile: Tile = {
    id: 'repeated', orientation: 'H', labels: [0, 0, 0, 0, 0, 0], variantX: 0, variantY: 0,
    atlasBounds, pixels: { width: 4, height: 2, pixels: new Uint8Array(32) },
  };
  const surface = { width: 10, height: 2, placements: [
    { tile, rect: { ...atlasBounds, x: -2 } },
    { tile, rect: { ...atlasBounds, x: 2 } },
    { tile, rect: { ...atlasBounds, x: 8 } },
  ] };
  const pixels = { ...tile.pixels, pixels: tile.pixels.pixels.slice() };
  pixels.pixels.set([255, 0, 0, 173], 4 * 5);
  pixels.pixels.set([0, 0, 0, 113], 4 * 6);
  const before = previewSource(surface, new Map());
  const after = previewSource(surface, new Map([[tile.id, pixels]]));
  const changed = { tileId: tile.id, pixels, bounds: { x: 1, y: 1, width: 2, height: 1 }, placements: [
    { rect: { x: 0, y: 1, width: 1, height: 1 }, sourceX: 2, sourceY: 1 },
    { rect: { x: 3, y: 1, width: 2, height: 1 }, sourceX: 1, sourceY: 1 },
    { rect: { x: 9, y: 1, width: 1, height: 1 }, sourceX: 1, sourceY: 1 },
  ] };
  expect(after.layoutVersion).toBe(before.layoutVersion);
  expect(after.changesSince?.(before)).toEqual([changed]);
  expect(before.changesSince?.(after)).toEqual([{ ...changed, pixels: tile.pixels }]);
  expect(after.changesSince?.(after)).toEqual([]);
  expect(after.changesSince?.(previewSource({ ...surface }, new Map()))).toBeUndefined();
});

it('reads exact cropped regions before and after the full snapshot is composed', () => {
  const tile: Tile = {
    id: 'foreground', orientation: 'H', labels: [0, 0, 0, 0, 0, 0], variantX: 0, variantY: 0,
    atlasBounds: { x: 0, y: 0, width: 2, height: 1 },
    pixels: { width: 2, height: 1, pixels: Uint8Array.of(255, 0, 0, 112, 0, 255, 0, 17) },
  };
  const rect = { x: 1, y: 1, width: 2, height: 2 };
  const surface = {
    width: 4, height: 3, background: { width: 4, height: 3, pixels: new Uint8Array(48).fill(60) },
    clearedAreas: [{ x: 0, y: 1, width: 2, height: 1 }],
    placements: [{ tile, rect: { ...tile.atlasBounds, y: 2 } }],
  };
  const expected = { width: 2, height: 2, pixels: Uint8Array.of(
    0, 0, 0, 0, 60, 60, 60, 60, 0, 255, 0, 17, 60, 60, 60, 60,
  ) };
  const preview = previewSource(surface, new Map());
  expect(preview.readRegion?.(rect)).toEqual(expected);
  preview.readPixels();
  expect(preview.readRegion?.(rect)).toEqual(expected);
  const isolated = previewSource(surface, new Map(), true);
  expect(isolated.readRegion?.(rect)?.pixels).toEqual(Uint8Array.of(
    0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 17, 0, 0, 0, 0,
  ));
});
