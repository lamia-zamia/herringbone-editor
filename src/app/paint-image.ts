import type { RgbaImage } from '../core/rgba-image';

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas 2D is unavailable');
  }
  return context;
}

// The view is only passed to putImageData, which copies into the premultiplied display canvas.
export function displayImageData({ width, height, pixels }: RgbaImage): ImageData {
  const bytes = pixels.buffer instanceof ArrayBuffer
    ? new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength)
    : new Uint8ClampedArray(pixels);
  return new ImageData(bytes, width, height);
}

export function paintImage(canvas: HTMLCanvasElement, image: RgbaImage): void {
  canvas.width = image.width;
  canvas.height = image.height;
  context2d(canvas).putImageData(displayImageData(image), 0, 0);
}
