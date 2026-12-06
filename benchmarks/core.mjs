import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { cpus, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const cases = [
  'atlas-import', 'atlas-export', 'corner-small', 'corner-medium', 'corner-large',
  'edge-large', 'repeated-seeds', 'validate-placements', 'compose-map',
  'artwork-stroke', 'artwork-incremental-preview', 'artwork-selection', 'artwork-undo-redo',
  ...(process.env.HERRINGBONE_REFERENCE_MANIFEST ? ['reference-import', 'reference-parse'] : []),
];

if (!process.argv[2]) {
  console.log(JSON.stringify({ node: process.version, v8: process.versions.v8, os: platform(), release: release(),
    cpu: cpus()[0]?.model, logicalCpus: cpus().length, ramBytes: totalmem() }));
  for (const name of cases) {
    const child = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), name], { stdio: 'inherit' });
    if (child.status !== 0) throw child.error ?? new Error(`Benchmark failed: ${name}`);
  }
} else {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.endsWith('.ts') && specifier.startsWith('.') && !specifier.endsWith('.ts')) {
        return nextResolve(specifier + '.ts', context);
      }
      return nextResolve(specifier, context);
    },
  });
  const { generateMap } = await import('../src/generator/generate-map.ts');
  const { renderMap } = await import('../src/generator/render-map.ts');
  const { mulberry32 } = await import('../src/generator/random.ts');
  const { validatePlacements } = await import('../src/core/validate-placements.ts');
  const { createAtlasTemplate } = await import('../src/format-stb/atlas-draft.ts');
  const { importAtlasPng, readAtlas } = await import('../src/format-stb/read-atlas.ts');
  const { encodeRgbaPng, exportAtlasPng } = await import('../src/format-stb/export-atlas.ts');
  const { decodePng } = await import('../src/png/decode-png.ts');
  const { syntheticTileset } = await import('../tests/synthetic-tileset.ts');

  const name = process.argv[2];
  const corner = { mode: 'corner', shortSide: 4, labelCounts: [2, 2, 2, 2], variantsX: 2, variantsY: 1 };
  const edge = { ...corner, mode: 'edge', labelCounts: [2, 2, 2, 2, 2, 2] };
  const small = { width: 128, height: 128 };
  const medium = { width: 1024, height: 768 };
  const large = { width: 3072, height: 2048 };
  let operation;
  let verify;
  if (name.startsWith('artwork-')) {
    const { artworkWorkload } = await import('./artwork.mjs');
    ({ operation, verify } = await artworkWorkload(name));
  } else if (name.startsWith('atlas-')) {
    const tileset = createAtlasTemplate({ ...corner, shortSide: 64, variantsX: 1 }, true);
    const image = tileset.sourceAtlas;
    // Block colours with transparent RGB, plus occasional opaque detail.
    const random = mulberry32(1234);
    for (const { atlasBounds: bounds } of tileset.tiles) {
      for (let y = 0; y < bounds.height; y++) {
        for (let x = 0; x < bounds.width; x++) {
          const offset = ((bounds.y + y) * image.width + bounds.x + x) * 4;
          const detail = random();
          const block = ((x >>> 3) * 19 + (y >>> 3) * 43) & 255;
          image.pixels[offset] = block;
          image.pixels[offset + 1] = (detail & 31) === 0 ? detail >>> 24 : block ^ 183;
          image.pixels[offset + 2] = block ^ 74;
          image.pixels[offset + 3] = (x & 16) === 0 ? 255 : 0;
        }
      }
    }
    const edited = tileset.tiles[0];
    const png = name === 'atlas-import' ? encodeRgbaPng(image) : null;
    operation = png ? () => importAtlasPng(png)
      : () => exportAtlasPng(tileset, new Map([[edited.id, edited.pixels]]));
    verify = png ? (result) => result.tileset?.tiles.length === tileset.tiles.length
      : (result) => result.byteLength > 0;
  } else if (name.startsWith('reference-')) {
    const manifest = JSON.parse(readFileSync(process.env.HERRINGBONE_REFERENCE_MANIFEST, 'utf8'));
    const bytes = manifest.templates.map(({ file }) => readFileSync(file));
    const images = name === 'reference-parse' ? bytes.map(decodePng) : null;
    operation = images ? () => images.map(readAtlas) : () => bytes.map(importAtlasPng);
    verify = (results) => results.length === 31
      && results.reduce((count, result) => count + (result.tileset?.tiles.length ?? 0), 0) === 1780;
  } else {
    const tileset = syntheticTileset(name === 'edge-large' ? edge : corner);
    const size = name === 'corner-small' ? small : ['corner-medium', 'repeated-seeds'].includes(name) ? medium : large;
    const generate = (seed) => generateMap(tileset, size, mulberry32(seed));
    if (name === 'validate-placements' || name === 'compose-map') {
      const { placements } = generate(1);
      operation = name === 'compose-map' ? () => renderMap(tileset, placements, size) : () => validatePlacements(tileset, placements);
      verify = name === 'compose-map' ? (result) => result.pixels.length === size.width * size.height * 4
        : (result) => result.length === 0;
    } else {
      operation = name === 'repeated-seeds'
        ? (seed) => Array.from({ length: 5 }, (_, index) => generate(seed * 5 + index))
        : (seed) => [generate(seed)];
      verify = (results) => results.every(({ placements, diagnostics }) => placements.length > 0 && diagnostics.length === 0);
    }
  }

  globalThis.gc();
  const baseline = process.memoryUsage();
  const peakRssBeforeKiB = process.resourceUsage().maxRSS;
  const samples = [];
  let maxHeapDelta = 0;
  let maxArrayBufferDelta = 0;
  for (let seed = 1; seed <= 11; seed++) {
    const start = performance.now();
    const result = operation(seed);
    samples.push(performance.now() - start);
    if (!verify(result)) throw new Error(`Invalid benchmark result: ${name}`);
    const used = process.memoryUsage();
    maxHeapDelta = Math.max(maxHeapDelta, used.heapUsed - baseline.heapUsed);
    maxArrayBufferDelta = Math.max(maxArrayBufferDelta, used.arrayBuffers - baseline.arrayBuffers);
  }
  const [coldMs, ...warm] = samples;
  warm.sort((left, right) => left - right);
  console.log(JSON.stringify({ name, coldMs, warmMedianMs: (warm[4] + warm[5]) / 2, warmP90Ms: warm[8],
    peakRssBeforeKiB, peakRssKiB: process.resourceUsage().maxRSS, maxHeapDelta, maxArrayBufferDelta }));
}
