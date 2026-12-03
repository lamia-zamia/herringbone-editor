import { rectContains, type Rect, type RgbaImage } from '../core/rgba-image';
import type { Tile } from '../core/tileset';
import type { PaintPixelFilter, PaintPixelTransform } from '../extension-api/editor-extension';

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
  fill: boolean, { accepts, transform, startImage = image }: {
    accepts?: PaintPixelFilter; transform?: PaintPixelTransform; startImage?: RgbaImage;
  } = {}): RgbaImage {
  const bounds = selection ?? { x: 0, y: 0, width: image.width, height: image.height };
  let pixels = image.pixels;
  const samples = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const startingPixels = startImage.pixels;
  const startingSamples = startImage === image ? samples
    : new DataView(startingPixels.buffer, startingPixels.byteOffset, startingPixels.byteLength);
  let output: DataView | undefined;
  const paint = (offset: number, apply = transform?.apply) => {
    const original = startingSamples.getUint32(offset);
    if (accepts && !accepts(original)) return;
    const next = apply ? apply(original) : colour;
    if (samples.getUint32(offset) === next) return;
    if (!output) {
      pixels = pixels.slice();
      output = new DataView(pixels.buffer);
    }
    writeColour(output, offset, next);
  };

  if (fill && rectContains(bounds, point.x, point.y)) {
    const start = pixelOffset(image, point);
    const target = samples.getUint32(start);
    if ((!transform && target === colour) || (accepts && !accepts(target))
      || (transform?.connects && !transform.connects(target, target))) return image;

    const queue = [start];
    const visited = new Uint8Array(image.width * image.height);
    visited[start / 4] = 1;
    for (const offset of queue) {
      const x = (offset / 4) % image.width;
      const y = Math.floor(offset / (4 * image.width));
      for (const next of [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }]) {
        if (!rectContains(bounds, next.x, next.y)) continue;
        const nextOffset = pixelOffset(image, next);
        if (visited[nextOffset / 4]) continue;
        visited[nextOffset / 4] = 1;
        const candidate = samples.getUint32(nextOffset);
        if ((transform?.connects ? transform.connects(target, candidate) : candidate === target)
          && (!accepts || accepts(candidate))) {
          queue.push(nextOffset);
        }
      }
    }
    function* originalRegion() {
      for (const offset of queue) yield samples.getUint32(offset);
    }
    const apply = transform?.forRegion?.(originalRegion());
    for (const offset of queue) paint(offset, apply);
  } else if (!fill && !transform?.forRegion) {
    for (const sample of linePixels(previous ?? point, point)) {
      if (rectContains(bounds, sample.x, sample.y)) paint(pixelOffset(image, sample));
    }
  }

  return pixels === image.pixels ? image : { ...image, pixels };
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
