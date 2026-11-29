import { isRgbaImage, type RgbaImage } from '../core/rgba-image';
import { validateConfig, type TilesetConfig } from '../core/tileset';

export const HEADER_PIXEL_COUNT = 3;
const CORNER_MODE_MARKER = 0xc0;

function headerSample(width: number, index: number): number {
  const rgbOffset = 3 * width - 1 - index;
  return Math.floor(rgbOffset / 3) * 4 + (rgbOffset % 3);
}

const headerMask = (index: number) => (55 * index) & 255;

type HeaderBytes = readonly [number, number, number, number, number, number, number, number, number];

function requireHeaderSpace(image: RgbaImage): void {
  if (!isRgbaImage(image) || image.width < HEADER_PIXEL_COUNT) {
    throw new RangeError('The header needs a valid RGBA image with at least three pixels per row.');
  }
}

/** RGB samples of row zero's last three pixels, read backwards and XOR-masked. */
export function decodeHeaderBytes(image: RgbaImage): HeaderBytes {
  requireHeaderSpace(image);
  const data = new DataView(image.pixels.buffer, image.pixels.byteOffset, image.pixels.byteLength);
  const sample = (index: number) => data.getUint8(headerSample(image.width, index)) ^ headerMask(index);
  return [sample(0), sample(1), sample(2), sample(3), sample(4), sample(5), sample(6), sample(7), sample(8)];
}

export function configFromHeader(bytes: HeaderBytes): TilesetConfig {
  if (!Array.isArray(bytes) || bytes.length !== 9 || Array.from(bytes).some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new RangeError('The atlas header must contain exactly nine bytes.');
  }
  const [first, second, third, fourth, fifth, sixth, seventh, eighth, ninth] = bytes;
  if (eighth === CORNER_MODE_MARKER) {
    return { mode: 'corner', labelCounts: [first, second, third, fourth], variantsX: fifth, variantsY: sixth, shortSide: seventh };
  }
  return { mode: 'edge', labelCounts: [first, second, third, fourth, fifth, sixth], variantsX: seventh, variantsY: eighth, shortSide: ninth };
}

export function writeHeader(image: RgbaImage, config: TilesetConfig): void {
  requireHeaderSpace(image);
  const [error] = validateConfig(config);
  if (error) throw new RangeError(error.message);
  const { labelCounts, variantsX, variantsY, shortSide } = config;
  const bytes = config.mode === 'corner'
    ? [...labelCounts, variantsX, variantsY, shortSide, CORNER_MODE_MARKER, 0xff]
    : [...labelCounts, variantsX, variantsY, shortSide];
  for (let index = 0; index < HEADER_PIXEL_COUNT; index++) {
    image.pixels[(image.width - 1 - index) * 4 + 3] = 255;
  }
  bytes.forEach((byte, index) => {
    image.pixels[headerSample(image.width, index)] = byte ^ headerMask(index);
  });
}
