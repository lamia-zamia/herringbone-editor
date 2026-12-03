import { rectContains, type Rect, type RgbaImage } from '../core/rgba-image';
import type { Tile } from '../core/tileset';
import type { PaintPixelFilter } from '../extension-api/editor-extension';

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

function* linePixels(from: PixelPoint, to: PixelPoint): Generator<PixelPoint> {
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

export function paintPixels(image: RgbaImage, point: PixelPoint, colour: number, selection: Rect | null, previous: PixelPoint | null,
  fill: boolean, accepts?: PaintPixelFilter): RgbaImage {
  const bounds = selection ?? { x: 0, y: 0, width: image.width, height: image.height };
  let pixels = image.pixels;
  let samples = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const paint = (offset: number) => {
    const previous = samples.getUint32(offset);
    if (previous === colour || accepts && !accepts(previous)) return;
    if (pixels === image.pixels) {
      pixels = pixels.slice();
      samples = new DataView(pixels.buffer);
    }
    samples.setUint32(offset, colour);
  };

  if (fill && rectContains(bounds, point.x, point.y)) {
    const start = pixelOffset(image, point);
    const target = samples.getUint32(start);
    if (target === colour || accepts && !accepts(target)) return image;

    // The replacement sample also marks the pixels already queued.
    const queue = [start];
    paint(start);
    for (const offset of queue) {
      const x = (offset / 4) % image.width;
      const y = Math.floor(offset / (4 * image.width));
      for (const next of [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }]) {
        if (!rectContains(bounds, next.x, next.y)) continue;
        const nextOffset = pixelOffset(image, next);
        if (samples.getUint32(nextOffset) === target) {
          paint(nextOffset);
          queue.push(nextOffset);
        }
      }
    }
  } else if (!fill) {
    for (const sample of linePixels(previous ?? point, point)) {
      if (rectContains(bounds, sample.x, sample.y)) paint(pixelOffset(image, sample));
    }
  }

  return pixels === image.pixels ? image : { ...image, pixels };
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
      if (!Number.isInteger(next) || next < 0 || next > 0xffffffff) throw new RangeError('Paint colour must be a packed unsigned RGBA value.');
      if (!output) {
        pixels = pixels.slice();
        output = new DataView(pixels.buffer);
      }
      output.setUint32(offset, next);
    }
  }
  return output ? { ...image, pixels } : image;
}
