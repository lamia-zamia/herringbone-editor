import { encode } from 'fast-png';
import { blitImage, isRgbaImage, type Rect, type RgbaImage } from '../core/rgba-image';
import type { Tile, Tileset } from '../core/tileset';
import { inspectAtlasImage } from './read-atlas';

export interface AtlasArtworkSource extends Pick<Tileset, 'sourceAtlas'> {
  readonly tiles: readonly Pick<Tile, 'id' | 'atlasBounds'>[];
}

export function encodeRgbaPng(image: RgbaImage): Uint8Array {
  if (!isRgbaImage(image)) throw new RangeError('The PNG requires a valid RGBA image within the image budget.');
  return encode({ width: image.width, height: image.height, data: image.pixels, depth: 8, channels: 4 });
}

export function exportAtlasPng(tileset: AtlasArtworkSource, artwork: ReadonlyMap<string, RgbaImage>): Uint8Array {
  return encodeRgbaPng(atlasImage(tileset, artwork));
}

export function atlasImage(tileset: AtlasArtworkSource, artwork: ReadonlyMap<string, RgbaImage>): RgbaImage {
  const atlas = tileset.sourceAtlas;
  const structure = inspectAtlasImage(atlas);
  if (!structure.config) throw new RangeError(structure.diagnostics.map(({ message }) => message).join(' '));
  if (!Array.isArray(tileset.tiles) || tileset.tiles.length !== structure.slots.length) {
    throw new RangeError('The source tiles must correspond to the atlas slots.');
  }
  const boundsById = new Map<string, Rect>();
  structure.slots.forEach(({ bounds }, index) => {
    const tile: Pick<Tile, 'id' | 'atlasBounds'> | undefined = tileset.tiles[index];
    if (!tile || typeof tile.id !== 'string' || !tile.id || boundsById.has(tile.id) || !tile.atlasBounds
      || tile.atlasBounds.x !== bounds.x || tile.atlasBounds.y !== bounds.y
      || tile.atlasBounds.width !== bounds.width || tile.atlasBounds.height !== bounds.height) {
      throw new RangeError('The source tiles must have unique IDs and match the atlas slot bounds.');
    }
    boundsById.set(tile.id, bounds);
  });
  for (const [tileId, image] of artwork) {
    const bounds = boundsById.get(tileId);
    if (!bounds || !isRgbaImage(image) || image.width !== bounds.width || image.height !== bounds.height) {
      throw new RangeError(`Artwork for tile ${tileId} does not fit the imported atlas layout`);
    }
  }
  if (artwork.size === 0) return atlas;
  const output = { ...atlas, pixels: atlas.pixels.slice() };
  for (const [tileId, bounds] of boundsById) {
    const image = artwork.get(tileId);
    if (image) blitImage(output, image, bounds.x, bounds.y);
  }

  return output;
}
