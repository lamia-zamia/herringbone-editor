import { convertIndexedToRgb, decode, type DecodedPng } from 'fast-png';
import { Inflate, type ZStream } from 'pako';
import { imageDimensionsFitBudget, MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE, type RgbaImage } from '../core/rgba-image';

export const MAX_PNG_BYTES = 80 * 1024 * 1024;
export class PngResourceLimitError extends Error {}

const MAX_METADATA_BYTES = 4 * 1024 * 1024;
const MAX_CHUNKS = 16_384;
const IHDR = 0x49484452;
const IDAT = 0x49444154;
const IEND = 0x49454e44;
const PLTE = 0x504c5445;
const TRNS = 0x74524e53;
const ICCP = 0x69434350;
const TEXT = 0x74455874;
const COLOUR_CHANNELS = new Map([[0, 1], [2, 3], [3, 1], [4, 2], [6, 4]]);
const ADAM7 = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
] as const;

interface TruecolourKeyChunk {
  readonly offset: number;
  readonly end: number;
  readonly key: Uint16Array;
}

function readTinyImageKey(data: DataView, offset: number, end: number): TruecolourKeyChunk {
  let crc = 0xffffffff;
  for (let index = offset + 4; index < end - 4; index++) {
    crc ^= data.getUint8(index);
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  if (((crc ^ 0xffffffff) >>> 0) !== data.getUint32(end - 4)) throw new Error('CRC mismatch for PNG transparency');
  return { offset, end, key: Uint16Array.of(data.getUint16(offset + 8), data.getUint16(offset + 10), data.getUint16(offset + 12)) };
}

function filteredSize(width: number, height: number, bitsPerPixel: number, interlaced: boolean): number {
  if (!interlaced) return (1 + Math.ceil(width * bitsPerPixel / 8)) * height;
  return ADAM7.reduce((size, [x, y, stepX, stepY]) => {
    if (x >= width || y >= height) return size;
    const passWidth = Math.ceil((width - x) / stepX);
    const passHeight = Math.ceil((height - y) / stepY);
    return size + (1 + Math.ceil(passWidth * bitsPerPixel / 8)) * passHeight;
  }, 0);
}

// fast-png's inflaters accumulate output. Validate zlib with a capped streaming sink before decoding.
function boundedInflate(limit: number, description: string) {
  const inflater = new Inflate({ windowBits: 15 });
  let stream: ZStream | undefined;
  let size = 0;
  inflater.onStart = (current) => { stream = current; };
  inflater.onData = (chunk) => {
    size += chunk.byteLength;
    if (size > limit) throw new PngResourceLimitError(description + ' exceeds its decoded size limit');
  };
  return {
    push(chunk: Uint8Array) {
      if (chunk.byteLength === 0) return;
      if (inflater.ended || !inflater.push(chunk) || stream?.avail_in !== 0) {
        throw new Error('Invalid compressed data in ' + description);
      }
    },
    finish() {
      if (!inflater.ended) throw new Error('Truncated compressed data in ' + description);
      return size;
    },
  };
}

function checkPngInput(bytes: Uint8Array): TruecolourKeyChunk | undefined {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected PNG bytes');
  if (bytes.byteLength > MAX_PNG_BYTES) {
    throw new PngResourceLimitError(`The PNG exceeds the ${MAX_PNG_BYTES / 1024 ** 2} MiB file limit.`);
  }
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.byteLength < 33 || data.getUint32(0) !== 0x89504e47 || data.getUint32(4) !== 0x0d0a1a0a
    || data.getUint32(8) !== 13 || data.getUint32(12) !== IHDR) {
    throw new Error('Missing PNG signature or IHDR image header');
  }
  const width = data.getUint32(16);
  const height = data.getUint32(20);
  if (width === 0 || height === 0) throw new Error('PNG image dimensions must be positive');
  if (!imageDimensionsFitBudget(width, height)) {
    throw new PngResourceLimitError(`The PNG is ${width}×${height} pixels. The limits are ${MAX_IMAGE_SIDE} pixels per side and ${MAX_IMAGE_PIXELS.toLocaleString('en-US')} pixels total.`);
  }
  const depth = data.getUint8(24);
  const colourType = data.getUint8(25);
  const interlace = data.getUint8(28);
  if (depth === 16) throw new Error('16-bit PNG samples are not supported: editing them as 8-bit would lose precision');
  if (colourType === 0 && depth < 8) throw new Error(`${depth}-bit greyscale PNGs are not supported`);
  if (colourType === 3 && depth < 8 && interlace === 1) {
    throw new Error('Interlaced PNGs with packed palette indexes are not supported');
  }
  const channels = COLOUR_CHANNELS.get(colourType);
  if (channels === undefined || (depth !== 8 && !(colourType === 3 && [1, 2, 4].includes(depth)))
    || data.getUint8(26) !== 0 || data.getUint8(27) !== 0 || interlace > 1) {
    throw new Error('Unsupported PNG image header');
  }

  const expectedSize = filteredSize(width, height, channels * depth, interlace === 1);
  const image = boundedInflate(expectedSize, 'PNG image data');
  let imageStarted = false;
  let imageEnded = false;
  let paletteEntries = 0;
  let hasTransparency = false;
  let tinyImageKey: TruecolourKeyChunk | undefined;
  let hasProfile = false;
  let metadataBytes = 0;
  let chunks = 1;
  for (let offset = 33; offset + 12 <= bytes.byteLength;) {
    if (++chunks > MAX_CHUNKS) throw new PngResourceLimitError('The PNG contains too many chunks');
    const length = data.getUint32(offset);
    const type = data.getUint32(offset + 4);
    const start = offset + 8;
    const end = start + length + 4;
    if (end > bytes.byteLength) throw new Error('Truncated PNG chunk');
    if (imageStarted && type !== IDAT) imageEnded = true;

    if (type === IDAT) {
      if (imageEnded || (colourType === 3 && paletteEntries === 0)) throw new Error('Misplaced PNG image data');
      imageStarted = true;
      image.push(bytes.subarray(start, end - 4));
    } else if (type === PLTE) {
      if (imageStarted || paletteEntries || hasTransparency || colourType === 0 || colourType === 4 || length === 0
        || length % 3 !== 0 || length > 3 * (colourType === 3 ? 2 ** depth : 256)) {
        throw new Error('Invalid or misplaced PNG palette');
      }
      paletteEntries = length / 3;
    } else if (type === TRNS) {
      const validLength = colourType === 3 ? length > 0 && length <= paletteEntries
        : colourType === 0 ? length === 2 : colourType === 2 && length === 6;
      if (imageStarted || hasTransparency || !validLength) throw new Error('Invalid or misplaced PNG transparency');
      hasTransparency = true;
      // fast-png compares the RGB key's three samples with the number of pixels.
      if (colourType === 2 && width * height < 3) tinyImageKey = readTinyImageKey(data, offset, end);
    } else if (type === IEND) {
      if (!imageStarted || length !== 0 || end !== bytes.byteLength) throw new Error('Invalid PNG IEND chunk');
      if (image.finish() !== expectedSize) throw new Error('PNG image data does not match the declared dimensions');
      return tinyImageKey;
    } else if (type === ICCP || type === TEXT) {
      metadataBytes += length;
      if (metadataBytes > MAX_METADATA_BYTES) throw new PngResourceLimitError('The PNG metadata exceeds the size limit');
      const keywordLength = bytes.subarray(start, start + Math.min(length, 80)).indexOf(0);
      if (keywordLength < 1) throw new Error('Invalid PNG metadata keyword');
      if (type === ICCP) {
        const method = start + keywordLength + 1;
        if (hasProfile || imageStarted || paletteEntries || method + 1 >= end - 4 || data.getUint8(method) !== 0) {
          throw new Error('Invalid or misplaced PNG colour profile');
        }
        hasProfile = true;
        const profile = boundedInflate(MAX_METADATA_BYTES, 'PNG colour profile');
        profile.push(bytes.subarray(method + 1, end - 4));
        profile.finish();
      }
    } else if ((type & 0x20000000) === 0) {
      throw new Error(type === IHDR ? 'The PNG has more than one IHDR image header' : 'Unsupported critical PNG chunk');
    }
    offset = end;
  }
  throw new Error('Missing PNG IEND chunk');
}

export function decodePng(bytes: Uint8Array): RgbaImage {
  const tinyImageKey = checkPngInput(bytes);
  let source = bytes;
  if (tinyImageKey) {
    const { offset, end } = tinyImageKey;
    source = new Uint8Array(bytes.byteLength - (end - offset));
    source.set(bytes.subarray(0, offset));
    source.set(bytes.subarray(end), offset);
  }
  const png = decode(source, { checkCrc: true });
  const { width, height, palette } = png;
  if (palette && png.channels === 1) {
    const [first] = palette;
    if (!first) throw new Error('The PNG palette is empty');
    const samples = convertIndexedToRgb(png);
    return { width, height, pixels: first.length === 4 ? samples : expandRgb(samples) };
  }
  return { width, height, pixels: directToRgba(png, tinyImageKey?.key ?? png.transparency) };
}

function expandRgb(samples: Uint8Array): Uint8Array {
  const rgba = new Uint8Array(samples.length / 3 * 4);
  for (let source = 0, target = 0; source < samples.length; source += 3, target += 4) {
    rgba.set(samples.subarray(source, source + 3), target);
    rgba[target + 3] = 255;
  }
  return rgba;
}

function directToRgba(png: DecodedPng, transparency: Uint16Array | undefined): Uint8Array {
  const { data, channels } = png;
  if (!(data instanceof Uint8Array)) throw new Error('Expected 8-bit PNG samples');
  if (channels === 4) return data;
  const samples = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const colourChannels = channels <= 2 ? 1 : 3;
  const pixelCount = png.width * png.height;
  const rgba = new Uint8Array(pixelCount * 4);
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    const source = pixel * channels;
    const target = pixel * 4;
    let matchesTransparentKey = transparency !== undefined;
    for (let channel = 0; channel < 3; channel++) {
      const value = samples.getUint8(source + (colourChannels === 1 ? 0 : channel));
      rgba[target + channel] = value;
      if (transparency && channel < colourChannels && value !== transparency[channel]) matchesTransparentKey = false;
    }
    rgba[target + 3] = channels === 2 ? samples.getUint8(source + colourChannels) : matchesTransparentKey ? 0 : 255;
  }
  return rgba;
}
