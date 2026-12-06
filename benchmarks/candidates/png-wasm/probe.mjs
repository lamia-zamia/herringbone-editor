import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { crc32, deflateSync, gzipSync } from 'node:zlib';
import os from 'node:os';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { encode as fastPngEncode } from 'fast-png';
import { createServer } from 'vite';

import { fileURLToPath, URL } from 'node:url';
import path from 'node:path';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const vite = await createServer({ root: repo, configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
const { decodePng } = await vite.ssrLoadModule('/src/png/decode-png.ts');
const { readAtlas, importAtlasPng } = await vite.ssrLoadModule('/src/format-stb/read-atlas.ts');
const { atlasImage } = await vite.ssrLoadModule('/src/format-stb/export-atlas.ts');
await vite.close();
const file = fs.readFileSync(new URL('./target/wasm32-unknown-unknown/release/png_probe.wasm', import.meta.url));
const rounded = (value) => Number(value.toFixed(3));
const warm = (operation, iterations = 11) => {
    const times = [];
    let terminal;
    globalThis.gc?.();
    const startingBuffersMiB = process.memoryUsage().arrayBuffers / 1024 ** 2;
    const startingMaxRssMiB = process.resourceUsage().maxRSS / 1024;
    for (let iteration = 0; iteration < iterations; iteration++) {
      const start = performance.now();
      terminal = operation();
      times.push(performance.now() - start);
    }
    const [cold, ...rest] = times;
    rest.sort((a, b) => a - b);
    return { firstMs: rounded(cold), medianMs: rounded(rest[Math.floor(rest.length / 2)]), outputBytes: terminal,
      startingBuffersMiB: rounded(startingBuffersMiB), peakRssIncreaseMiB: rounded(process.resourceUsage().maxRSS / 1024 - startingMaxRssMiB),
      wasmRetainedMiB: memory.buffer.byteLength / 1024 ** 2 };
};
const start = performance.now();
const { instance } = await globalThis.WebAssembly.instantiate(file);
const initializationMs = rounded(performance.now() - start);
const { memory, allocate, release, decode, encode } = instance.exports;
const withWasmInput = (bytes, operation) => {
    const sourcePointer = allocate(bytes.byteLength);
    try {
        new Uint8Array(memory.buffer, sourcePointer, bytes.byteLength).set(bytes);
        const result = operation(sourcePointer);
        if (result === 0n) throw new Error('Rejected');
        const pointer = Number(result & 0xFFFFFFFFn);
        const length = Number(result >> 32n);
        try {
            return new Uint8Array(memory.buffer, pointer, length).slice();
        } finally {
            release(pointer, length);
        }
    } finally {
        release(sourcePointer, bytes.byteLength);
    }
};
const wasmDecode = (bytes) => {
    const data = withWasmInput(bytes, pointer => decode(pointer, bytes.byteLength));
    const header = new DataView(data.buffer, 0, 8);
    return { width: header.getUint32(0, true), height: header.getUint32(4, true), pixels: data.subarray(8) };
};
const wasmEncode = (image, fast) => withWasmInput(image.pixels, pointer => encode(pointer, image.width, image.height, +fast));
const manifestPath = process.env.HERRINGBONE_REFERENCE_MANIFEST;
const syntheticAtlases = ['corner-distinct', 'corner-pairs', 'edge-distinct', 'edge-pairs'];
const files = manifestPath
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')).templates.map(({ file }) => file)
    : syntheticAtlases.map(name => path.join(repo, 'tests/fixtures/generation', name + '.png'));
const inputs = files.map(file => fs.readFileSync(file));
const fixtureDir = path.join(repo, 'tests/fixtures/png');
const fixture = Object.entries(JSON.parse(fs.readFileSync(path.join(fixtureDir, 'expected.json'), 'utf8')));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const checked = (fn) => { try { return fn(); } catch { return undefined; } };
const chunk = (name, data = Buffer.alloc(0)) => {
    const output = Buffer.alloc(12 + data.length);
    output.writeUInt32BE(data.length, 0);
    output.write(name, 4, 'ascii');
    output.set(data, 8);
    output.writeUInt32BE(crc32(output.subarray(4, 8 + data.length)), 8 + data.length);
    return output;
};
const createHeader = (width = 1, height = 1, colourType = 6) => {
    const fields = Buffer.alloc(13);
    fields.writeUInt32BE(width, 0);
    fields.writeUInt32BE(height, 4);
    fields[8] = 8;
    fields[9] = colourType;
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', fields)]);
};
const header = createHeader();
const row = Uint8Array.of(0, 9, 17, 18, 0);
const encoded = deflateSync(row);
const corrupt = Buffer.from(encoded);
corrupt.writeUInt32BE(0, corrupt.length - 4);
const data = chunk('IDAT', encoded);
const end = chunk('IEND');
const cases = {
    'size-limit': [createHeader(8192, 8192)],
    'oversized-scanlines': [header, chunk('IDAT', deflateSync(Buffer.alloc(2 ** 20))), end],
    'oversized-icc': [header, chunk('iCCP', Buffer.concat([Buffer.from([65, 0, 0]), deflateSync(Buffer.alloc(5 * 2 ** 20))])), data, end],
    'short-scanlines': [header, chunk('IDAT', deflateSync(row.subarray(0, -1))), end],
    'truncated-zlib': [header, chunk('IDAT', encoded.subarray(0, -1)), end],
    'corrupt-adler32': [header, chunk('IDAT', corrupt), end],
    'extra-after-zlib': [header, chunk('IDAT', Buffer.concat([encoded, Buffer.of(0)])), end],
    'duplicate-ihdr': [header, data, header.subarray(8), end],
    'split-idat': [header, data, chunk('tEXt', Uint8Array.of(65, 0)), data, end],
    'bad-iend': [header, data, chunk('IEND', Uint8Array.of(0))],
    'after-iend': [header, data, end, end],
    'unknown-critical': [header, chunk('ABCD'), data, end],
    'bad-text': [header, chunk('tEXt', Uint8Array.of(65)), data, end],
};
const atlases = inputs.map(input => importAtlasPng(input).tileset);
if (atlases.some(atlas => !atlas)) throw new Error('Reference atlas failed');
const empty = new Map();
const width = 2048;
const height = 2048;
const pixels = new Uint8Array(width * height * 4);
let rng = 38459400;
for (let index = 0; index < width * height; index++) {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const colour = ((rng >>> 30) === 3) ? rng : index >>> 7;
    pixels[index * 4] = colour;
    pixels[index * 4 + 1] = colour >>> 8;
    pixels[index * 4 + 2] = colour >>> 16;
    pixels[index * 4 + 3] = colour >>> 24;
}
const largeImage = { width, height, pixels };
const encodeWithFastPng = ({ width, height, pixels }, level) =>
    fastPngEncode({ width, height, data: pixels, depth: 8, channels: 4 }, { zlib: { level } });
const largePng = encodeWithFastPng(largeImage, 3);

function verifyCandidate() {
    const fixtures = fixture.map(([name, expected]) => {
        const output = checked(() => wasmDecode(fs.readFileSync(path.join(fixtureDir, name))));
        return [name, Boolean(expected.rejected ? output === undefined
            : output && expected.width === output.width && expected.height === output.height && expected.rgbaSha256 === hash(output.pixels))];
    });
    const malformedAccepted = Object.entries(cases)
        .filter(([, chunks]) => checked(() => wasmDecode(Buffer.concat(chunks)))).map(([name]) => name);
    for (const input of inputs) {
        if (hash(wasmDecode(input).pixels) !== hash(decodePng(input).pixels)) throw new Error('Reference sample mismatch');
    }
    for (const image of [largeImage, ...atlases.map(atlas => atlas.sourceAtlas)]) {
        const expected = hash(image.pixels);
        for (const encoded of [wasmEncode(image, true), wasmEncode(image, false), encodeWithFastPng(image, 1)]) {
            if (hash(decodePng(encoded).pixels) !== expected) throw new Error('Export sample mismatch');
        }
    }
    return { fixturesMatched: fixtures.filter(([, matches]) => matches).length, fixtures, malformedAccepted };
}

const methods = {
    referenceDecodeParseTypeScript: () => { for (const input of inputs) importAtlasPng(input); },
    referenceDecodeParseWasm: () => { for (const input of inputs) readAtlas(wasmDecode(input)); },
    largeDecodeTypescript: () => { return decodePng(largePng).pixels.length; },
    largeDecodeWasm: () => { return wasmDecode(largePng).pixels.length; },
    referenceExportFastPngLevelOne: () => atlases.reduce((count, atlas) => count + encodeWithFastPng(atlasImage(atlas, empty), 1).length, 0),
    referenceExportFastPngLevelThree: () => atlases.reduce((count, atlas) => count + encodeWithFastPng(atlasImage(atlas, empty), 3).length, 0),
    referenceExportWasmFast: () => atlases.reduce((count, atlas) => count + wasmEncode(atlasImage(atlas, empty), true).length, 0),
    referenceExportWasmBalanced: () => atlases.reduce((count, atlas) => count + wasmEncode(atlasImage(atlas, empty), false).length, 0),
    largeEncodeFastPngLevelOne: () => encodeWithFastPng(largeImage, 1).length,
    largeEncodeFastPngLevelThree: () => encodeWithFastPng(largeImage, 3).length,
    largeEncodeWasmFast: () => wasmEncode(largeImage, true).length,
    largeEncodeWasmBalanced: () => wasmEncode(largeImage, false).length,
};
const requested = process.argv[2];
const candidate = {
    node: process.version, os: os.release(), cpu: os.cpus()[0].model.trim(),
    wasmBytes: file.length, gzipWasmBytes: gzipSync(file).length, initializationMs,
    atlasCount: inputs.length,
};
if (requested === '--check') {
    process.stdout.write(JSON.stringify({ ...candidate, ...verifyCandidate() }, null, 2) + '\n');
} else {
    const operations = Object.entries(methods).filter(([name]) =>
        !requested || name === requested || (requested === '--levels' && name.includes('FastPng')));
    if (!operations.length) throw new Error('Unknown operation. Choose one of ' + Object.keys(methods).join(', '));
    const numbers = Object.fromEntries(operations.map(([name, operation]) => [name, warm(operation)]));
    process.stdout.write(JSON.stringify({ ...candidate, numbers }, null, 2) + '\n');
}
