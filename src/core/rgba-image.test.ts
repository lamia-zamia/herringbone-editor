import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../generator/random';
import { blitImage, cropImage } from './rgba-image';

describe('RGBA rectangles', () => {
  it('copies random straight samples exactly, clipped on both axes', () => {
    const random = mulberry32(81);
    for (let run = 0; run < 64; run++) {
      const width = 2 + random() % 8;
      const height = 2 + random() % 8;
      const source = { width, height, pixels: Uint8Array.from({ length: width * height * 4 }, () => random() % 256) };
      source.pixels.set([98, 19, 52, 0]);
      const x = random() % (width * 2) - width;
      const y = random() % (height * 2) - height;
      const destination = { width, height, pixels: new Uint8Array(width * height * 4).fill(123) };
      const expected = destination.pixels.slice();
      for (let row = 0; row < height; row++) {
        for (let column = 0; column < width; column++) {
          const sourceRow = row - y;
          const sourceColumn = column - x;
          if (sourceRow < 0 || sourceRow >= height || sourceColumn < 0 || sourceColumn >= width) continue;
          const offset = (sourceRow * width + sourceColumn) * 4;
          expected.set(source.pixels.slice(offset, offset + 4), (row * width + column) * 4);
        }
      }
      blitImage(destination, source, x, y);
      expect(destination.pixels).toEqual(expected);

      const sampleX = random() % width;
      const sampleY = random() % height;
      const sampleOffset = (sampleY * width + sampleX) * 4;
      expect(cropImage(source, { x: sampleX, y: sampleY, width: 1, height: 1 }).pixels)
        .toEqual(source.pixels.slice(sampleOffset, sampleOffset + 4));
    }
  });

  it('preserves source rows when the blit overlaps the same buffer', () => {
    const image = { width: 1, height: 3, pixels: new Uint8Array([57, 99, 83, 0, 11, 21, 31, 255, 46, 39, 90, 255]) };
    blitImage(image, image, 0, 1);
    expect(Array.from(image.pixels)).toEqual([57, 99, 83, 0, 57, 99, 83, 0, 11, 21, 31, 255]);
  });

  it('rejects malformed images, invalid crops and fractional blit positions', () => {
    const image = { width: 1, height: 1, pixels: new Uint8Array(4) };
    expect(() => cropImage(image, { x: -1, y: 0, width: 1, height: 1 })).toThrow(RangeError);
    expect(() => blitImage(image, { ...image, pixels: new Uint8Array(3) }, 0, 0)).toThrow(RangeError);
    expect(() => blitImage(image, image, 0.5, 0)).toThrow(RangeError);
  });
});
