import type { Tileset, TilesetConfig } from '../src/core/tileset';
import { enumerateSlots } from '../src/format-stb/layout';

/** Every STB slot as a tile with transparent pixels: a complete tileset, with no PNG involved. */
export function syntheticTileset(config: TilesetConfig): Tileset {
  const tiles = enumerateSlots(config).map((slot) => ({
    id: `${slot.orientation}${slot.index}`,
    orientation: slot.orientation,
    labels: slot.labels,
    variantX: slot.variantX,
    variantY: slot.variantY,
    atlasBounds: slot.bounds,
    pixels: { width: slot.bounds.width, height: slot.bounds.height, pixels: new Uint8Array(slot.bounds.width * slot.bounds.height * 4) },
  }));
  return { config, tiles, sourceAtlas: { width: 1, height: 1, pixels: new Uint8Array(4) } };
}
