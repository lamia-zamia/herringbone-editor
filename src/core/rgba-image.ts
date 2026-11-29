/** Straight (not premultiplied) 8-bit RGBA samples, row-major from the top-left pixel. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const MAX_IMAGE_SIDE = 8192;
export const MAX_IMAGE_PIXELS = 16_777_216;

export function imageDimensionsFitBudget(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && width > 0 && width <= MAX_IMAGE_SIDE
    && Number.isSafeInteger(height) && height > 0 && height <= MAX_IMAGE_SIDE
    && width * height <= MAX_IMAGE_PIXELS;
}

export function isRgbaImage(value: unknown): value is RgbaImage {
  return value !== null && typeof value === 'object'
    && 'width' in value && typeof value.width === 'number' && 'height' in value && typeof value.height === 'number'
    && imageDimensionsFitBudget(value.width, value.height)
    && 'pixels' in value && value.pixels instanceof Uint8Array && value.pixels.length === value.width * value.height * 4;
}

export const rectContains = (rect: Rect, x: number, y: number) =>
  x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;

export function rectFitsImage(rect: Rect, image: Pick<RgbaImage, 'width' | 'height'>): boolean {
  return rect !== null && typeof rect === 'object'
    && Number.isSafeInteger(rect.x) && rect.x >= 0 && Number.isSafeInteger(rect.y) && rect.y >= 0
    && Number.isSafeInteger(rect.width) && rect.width > 0 && Number.isSafeInteger(rect.height) && rect.height > 0
    && rect.x + rect.width <= image.width && rect.y + rect.height <= image.height;
}

export function cropImage(image: RgbaImage, rect: Rect): RgbaImage {
  if (!isRgbaImage(image) || !rectFitsImage(rect, image)) {
    throw new RangeError('The crop rectangle must fit inside a valid RGBA image.');
  }
  const rowLength = rect.width * 4;
  const pixels = new Uint8Array(rowLength * rect.height);
  for (let row = 0; row < rect.height; row++) {
    const start = ((rect.y + row) * image.width + rect.x) * 4;
    pixels.set(image.pixels.subarray(start, start + rowLength), row * rowLength);
  }
  return { width: rect.width, height: rect.height, pixels };
}

/** Writes straight samples, clipping them at the destination edges. */
export function blitImage(destination: RgbaImage, image: RgbaImage, x: number, y: number): void {
  if (!isRgbaImage(destination) || !isRgbaImage(image) || !Number.isSafeInteger(x) || !Number.isSafeInteger(y)) {
    throw new RangeError('A blit requires valid RGBA images and integer coordinates.');
  }
  const firstColumn = Math.max(0, -x);
  const rowLength = (Math.min(image.width, destination.width - x) - firstColumn) * 4;
  const firstRow = Math.max(0, -y);
  const lastRow = Math.min(image.height, destination.height - y);
  if (rowLength <= 0 || firstRow >= lastRow) return;
  const source = image.pixels.buffer === destination.pixels.buffer ? image.pixels.slice() : image.pixels;
  for (let row = firstRow; row < lastRow; row++) {
    const sourceStart = (row * image.width + firstColumn) * 4;
    const destinationStart = ((y + row) * destination.width + x + firstColumn) * 4;
    destination.pixels.set(source.subarray(sourceStart, sourceStart + rowLength), destinationStart);
  }
}
