import { placedTiles, type Placement } from '../core/placement';
import { blitImage, imageDimensionsFitBudget, isRgbaImage, type RgbaImage } from '../core/rgba-image';
import { tileDimensions, validateConfig, type Tileset } from '../core/tileset';
import type { MapSize } from './generate-map';

/** Copies each placed tile's samples unchanged, clipped at the map edges. Pixels no tile covers stay 0. */
export function renderMap(tileset: Pick<Tileset, 'config' | 'tiles'>, placements: readonly Placement[], size: MapSize): RgbaImage {
  if (!size || !imageDimensionsFitBudget(size.width, size.height)) {
    throw new RangeError('The map dimensions are outside the image budget.');
  }
  const [error] = validateConfig(tileset?.config);
  if (error) throw new RangeError(error.message);
  const { shortSide } = tileset.config;
  const tiles = placedTiles(tileset, placements);
  for (const tile of tileset.tiles) {
    const { width, height } = tileDimensions(tile.orientation, shortSide);
    if (!isRgbaImage(tile.pixels) || tile.pixels.width !== width || tile.pixels.height !== height) {
      throw new RangeError('Artwork for tile ' + tile.id + ' does not match its dimensions.');
    }
  }
  const image = { ...size, pixels: new Uint8Array(size.width * size.height * 4) };
  for (const { tile, x, y } of tiles) blitImage(image, tile.pixels, x * shortSide, y * shortSide);
  return image;
}
