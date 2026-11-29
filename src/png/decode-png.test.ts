import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import expected from '../../tests/fixtures/png/expected.json';
import { decodePng, MAX_PNG_BYTES, PngResourceLimitError } from './decode-png';

const fixtureDirectory = new URL('../../tests/fixtures/png/', import.meta.url);

describe('decodePng matches Pillow-decoded samples', () => {
  for (const [name, entry] of Object.entries(expected)) {
    it(name, () => {
      const bytes = readFileSync(new URL(name, fixtureDirectory));
      if ('rejected' in entry) {
        expect(() => decodePng(bytes)).toThrow();
        return;
      }
      const image = decodePng(bytes);
      expect([image.width, image.height]).toEqual([entry.width, entry.height]);
      expect(createHash('sha256').update(image.pixels).digest('hex')).toBe(entry.rgbaSha256);
    });
  }
});

function chunk(name: string, data: Uint8Array = new Uint8Array()): Buffer {
  const output = Buffer.alloc(12 + data.length);
  output.writeUInt32BE(data.length, 0);
  output.write(name, 4, 'ascii');
  output.set(data, 8);
  output.writeUInt32BE(crc32(output.subarray(4, 8 + data.length)), 8 + data.length);
  return output;
}

function pngHeader(width = 1, height = 1, colourType = 6): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = colourType;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header)]);
}

const row = Uint8Array.of(0, 9, 17, 18, 0);
const imageData = chunk('IDAT', deflateSync(row));
const end = chunk('IEND');

describe('PNG resource and structure checks', () => {
  it('rejects image data that inflates beyond the declared scanline budget', () => {
    const oversized = chunk('IDAT', deflateSync(Buffer.alloc(2 ** 20)));
    expect(() => decodePng(Buffer.concat([pngHeader(), oversized, end]))).toThrow(PngResourceLimitError);
  });

  it('rejects oversized compressed ICC profiles independently of the image', () => {
    const profile = chunk('iCCP', Buffer.concat([Buffer.from([65, 0, 0]), deflateSync(Buffer.alloc(5 * 2 ** 20))]));
    expect(() => decodePng(Buffer.concat([pngHeader(), profile, imageData, end]))).toThrow(/colour profile.*size limit/i);
  });

  it('rejects encoded size and pixel budgets before decoding', () => {
    expect(() => decodePng(new Uint8Array(MAX_PNG_BYTES + 1))).toThrow(PngResourceLimitError);
    expect(() => decodePng(pngHeader(8192, 8192))).toThrow(PngResourceLimitError);
  });

  it('rejects short scanlines and truncated or corrupt zlib even with valid chunk CRCs', () => {
    const compressed = deflateSync(row);
    const corrupt = Buffer.from(compressed);
    corrupt.writeUInt32BE(0, corrupt.length - 4);
    for (const data of [deflateSync(row.subarray(0, -1)), compressed.subarray(0, -1), corrupt]) {
      expect(() => decodePng(Buffer.concat([pngHeader(), chunk('IDAT', data), end]))).toThrow();
    }
  });

  it('reads IDAT split across arbitrary boundaries and preserves RGB beneath zero alpha', () => {
    const data = [...deflateSync(row)].map((byte) => chunk('IDAT', Uint8Array.of(byte)));
    expect(decodePng(Buffer.concat([pngHeader(), ...data, end])).pixels).toEqual(Uint8Array.of(9, 17, 18, 0));
  });

  it('reads a truecolour transparency key in a one-pixel image and verifies its CRC', () => {
    const key = chunk('tRNS', Uint8Array.of(0, 9, 0, 17, 0, 18));
    const samples = chunk('IDAT', deflateSync(Uint8Array.of(0, 9, 17, 18)));
    const png = Buffer.concat([pngHeader(1, 1, 2), key, samples, end]);
    expect(decodePng(png).pixels).toEqual(Uint8Array.of(9, 17, 18, 0));

    key.writeUInt32BE(0, key.length - 4);
    expect(() => decodePng(Buffer.concat([pngHeader(1, 1, 2), key, samples, end]))).toThrow(/CRC mismatch/i);
  });

  it.each([
    [pngHeader(), imageData, pngHeader().subarray(8), end],
    [pngHeader(), imageData, chunk('tEXt', Uint8Array.of(65, 0)), imageData, end],
    [pngHeader(), imageData, chunk('IEND', Uint8Array.of(0))],
    [pngHeader(), imageData, end, end],
    [pngHeader(), chunk('ABCD'), imageData, end],
    [pngHeader(), chunk('tEXt', Uint8Array.of(65)), imageData, end],
  ].map((parts) => ({ parts })))('rejects invalid chunk ordering, structure or content (%#)', ({ parts }) => {
    const png = Buffer.concat(parts);
    expect(() => decodePng(png)).toThrow();
  });
});
