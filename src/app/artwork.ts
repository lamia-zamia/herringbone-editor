import { rectContains, type Rect, type RgbaImage } from '../core/rgba-image';
import type { Tile } from '../core/tileset';
import type { PixelToolStroke } from '../extension-api/editor-extension';

export interface PixelPoint {
  readonly x: number;
  readonly y: number;
}

export interface TileSelection {
  readonly tileId: string;
  readonly rect: Rect;
}

export interface ArtworkPlacement {
  readonly tile: Tile;
  readonly rect: Rect;
}

export interface ArtworkSurface {
  readonly width: number;
  readonly height: number;
  readonly background?: RgbaImage;
  readonly clearedAreas?: readonly Rect[];
  readonly placements: readonly ArtworkPlacement[];
}

export type Artwork = ReadonlyMap<string, RgbaImage>;

export const tileArtwork = (artwork: Artwork, tile: Tile): RgbaImage => artwork.get(tile.id) ?? tile.pixels;

export const pixelOffset = (image: RgbaImage, { x, y }: PixelPoint) => (y * image.width + x) * 4;

export function readColour(pixels: Uint8Array, offset: number): number {
  return new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength).getUint32(offset);
}

export function* linePixels(from: PixelPoint, to: PixelPoint): Generator<PixelPoint> {
  let { x, y } = from;
  const width = Math.abs(to.x - x);
  const height = -Math.abs(to.y - y);
  const stepX = Math.sign(to.x - x);
  const stepY = Math.sign(to.y - y);
  let error = width + height;
  for (;;) {
    yield { x, y };
    if (x === to.x && y === to.y) return;
    const doubled = 2 * error;
    if (doubled >= height) {
      error += height;
      x += stepX;
    }
    if (doubled <= width) {
      error += width;
      y += stepY;
    }
  }
}

export function mapStrokePixels(image: RgbaImage, points: Iterable<PixelPoint>, selection: Rect | null,
  { apply, connectedRegion }: PixelToolStroke, previousVisits?: Uint8Array, trackVisits = true) {
  const bounds = selection ?? { x: 0, y: 0, width: image.width, height: image.height };
  let pixels = image.pixels;
  const samples = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  let output: DataView | undefined;
  let visits: Uint8Array | undefined;

  const paint = (offset: number, original: number) => {
    if (trackVisits) {
      visits ??= previousVisits?.slice() ?? new Uint8Array(image.width * image.height);
      visits[offset / 4] = 1;
    }
    const next = apply(original);
    if (original === next) return;
    if (!output) {
      pixels = pixels.slice();
      output = new DataView(pixels.buffer);
    }
    writeColour(output, offset, next);
  };

  for (const point of points) {
    if (!rectContains(bounds, point.x, point.y)) continue;
    const start = pixelOffset(image, point);
    if ((visits ?? previousVisits)?.[start / 4]) continue;
    const original = samples.getUint32(start);
    if (connectedRegion && !connectedRegion(original)) continue;
    paint(start, original);
    if (!connectedRegion) continue;
    const queue = [start];
    for (const offset of queue) {
      const x = (offset / 4) % image.width;
      const y = Math.floor(offset / (4 * image.width));
      for (const next of [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }]) {
        if (!rectContains(bounds, next.x, next.y)) continue;
        const nextOffset = pixelOffset(image, next);
        if (visits?.[nextOffset / 4]) continue;
        const candidate = samples.getUint32(nextOffset);
        if (connectedRegion(candidate)) {
          paint(nextOffset, candidate);
          queue.push(nextOffset);
        }
      }
    }
  }

  return { image: output ? { ...image, pixels } : image, visits: visits ?? previousVisits };
}

export function paintPixels(image: RgbaImage, point: PixelPoint, colour: number, selection: Rect | null, previous: PixelPoint | null,
  fill: boolean): RgbaImage {
  if (!fill) return mapStrokePixels(image, linePixels(previous ?? point, point), selection, { apply: () => colour }, undefined, false).image;
  if (!rectContains(selection ?? { x: 0, y: 0, width: image.width, height: image.height }, point.x, point.y)) return image;
  const target = readColour(image.pixels, pixelOffset(image, point));
  if (target === colour) return image;
  return mapStrokePixels(image, [point], selection, { apply: () => colour, connectedRegion: (rgba) => rgba === target }).image;
}

function writeColour(output: DataView, offset: number, rgba: number) {
  if (!Number.isInteger(rgba) || rgba < 0 || rgba > 0xffffffff) throw new RangeError('Paint colour must be a packed unsigned RGBA value.');
  output.setUint32(offset, rgba);
}

export function transformPixels(image: RgbaImage, bounds: Rect, transform: (rgba: number) => number): RgbaImage {
  let pixels = image.pixels;
  const source = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  let output: DataView | undefined;
  for (let y = bounds.y; y < bounds.y + bounds.height; y++) {
    for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
      const offset = pixelOffset(image, { x, y });
      const previous = source.getUint32(offset);
      const next = transform(previous);
      if (next === previous) continue;
      if (!output) {
        pixels = pixels.slice();
        output = new DataView(pixels.buffer);
      }
      writeColour(output, offset, next);
    }
  }
  return output ? { ...image, pixels } : image;
}
