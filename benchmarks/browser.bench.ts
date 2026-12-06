import { cpus, platform, release, totalmem } from 'node:os';
import { expect, test, type Page } from '@playwright/test';
import { createAtlasTemplate } from '../src/format-stb/atlas-draft';
import { encodeRgbaPng } from '../src/format-stb/export-atlas';
import { mulberry32 } from '../src/generator/random';

const atlasName = 'Tileset atlas artwork';
const mapName = 'Generated map artwork';

function atlasFixture(shortSide: number, variantsX: number, variantsY: number) {
  const { sourceAtlas, config, tiles } = createAtlasTemplate(
    { mode: 'corner', labelCounts: [1, 1, 1, 1], shortSide, variantsX, variantsY }, true,
  );
  const next = mulberry32(24601);
  for (const [index, { atlasBounds: bounds }] of tiles.entries()) {
    for (let y = bounds.y; y < bounds.y + bounds.height; y++) {
      for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
        const offset = (y * sourceAtlas.width + x) * 4;
        const noise = index > 0 && shortSide > 16 ? next() >>> 25 : 0;
        sourceAtlas.pixels.set([60 + noise, 120, 25 + index * 6, 255], offset);
      }
    }
  }
  return {
    file: { name: `synthetic-${shortSide}.png`, mimeType: 'image/png', buffer: Buffer.from(encodeRgbaPng(sourceAtlas)) },
    config,
    tiles,
  };
}

interface WorkerMetrics {
  script: string;
  constructMs: number;
  postMs?: number;
  roundTripMs?: number;
  placements?: number;
  transferredBytes?: number;
}

interface Sample {
  name: string;
  start: number;
  firstFrame?: number;
  lastFrame?: number;
  finished: number;
  maxFrameGapMs: number;
  longTaskMs: number;
  longTaskCount: number;
  jsHeapStartBytes: number;
  jsHeapSampledPeakBytes: number;
  imageDataAllocatedBytes: number;
  largestImageDataBytes: number;
  canvasUploadBytes: number;
  canvasUploadCalls: number;
  canvasUploadMs: number;
  workers: WorkerMetrics[];
}

interface Probe {
  arm(name: string, event: string): void;
  finish(): Promise<Sample>;
  hasCanvas(label: string): boolean;
}

declare global {
  interface Window {
    benchmarkProbe: Probe;
  }
}

function installProbe() {
  const heap = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
  let active: Sample | undefined;
  let previousFrame = performance.now();
  let pendingVisualFrame = false;
  const drawn = new Set<string>();
  const observer = new PerformanceObserver((list) => {
    if (!active?.start) return;
    for (const entry of list.getEntries()) {
      const overlap = entry.startTime + entry.duration - Math.max(active.start, entry.startTime);
      if (overlap <= 0) continue;
      active.longTaskMs += overlap;
      active.longTaskCount++;
    }
  });
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) observer.observe({ type: 'longtask' });
  const sampleFrame = (time: number) => {
    if (active?.start) {
      active.jsHeapSampledPeakBytes = Math.max(active.jsHeapSampledPeakBytes, heap());
      active.maxFrameGapMs = Math.max(active.maxFrameGapMs, time - previousFrame);
    }
    previousFrame = time;
    requestAnimationFrame(sampleFrame);
  };
  requestAnimationFrame(sampleFrame);

  const mark = () => {
    if (!active?.start || pendingVisualFrame) return;
    pendingVisualFrame = true;
    const sample = active;
    requestAnimationFrame(() => {
      pendingVisualFrame = false;
      requestAnimationFrame(() => {
        const elapsed = performance.now() - sample.start;
        sample.firstFrame ??= elapsed;
        sample.lastFrame = elapsed;
      });
    });
  };
  new MutationObserver((entries) => {
    if (entries.some(({ target }) => target instanceof Element
      && target.matches('.canvas-world, .artwork-surface, .artwork-selection'))) mark();
  }).observe(document, { subtree: true, attributeFilter: ['style', 'd'] });

  const canvas = CanvasRenderingContext2D.prototype;
  const recordImageData = (image: ImageData) => {
    if (active?.start) {
      active.imageDataAllocatedBytes += image.data.byteLength;
      active.largestImageDataBytes = Math.max(active.largestImageDataBytes, image.data.byteLength);
    }
    return image;
  };
  window.ImageData = new Proxy(ImageData, {
    construct(target, args: ConstructorParameters<typeof ImageData>) {
      return recordImageData(new target(...args));
    },
  });
  const putImageData = canvas.putImageData;
  canvas.putImageData = new Proxy(putImageData, {
    apply(target, context: CanvasRenderingContext2D, args: [ImageData, ...number[]]) {
      if (!active?.start || !context.canvas.matches('canvas.pixel-canvas')) return Reflect.apply(target, context, args);
      const start = performance.now();
      Reflect.apply(target, context, args);
      active.canvasUploadMs += performance.now() - start;
      active.canvasUploadCalls++;
      active.canvasUploadBytes += args[0].data.byteLength;
      active.jsHeapSampledPeakBytes = Math.max(active.jsHeapSampledPeakBytes, heap());
      drawn.add(context.canvas.getAttribute('aria-label') ?? '');
      mark();
    },
  });
  canvas.createImageData = new Proxy(canvas.createImageData, {
    apply(target, context: CanvasRenderingContext2D, args: unknown[]) {
      const image = Reflect.apply(target, context, args) as ImageData;
      return context.canvas.matches('canvas.pixel-canvas') ? recordImageData(image) : image;
    },
  });

  const records = new WeakMap<Worker, { metrics: WorkerMetrics; posted: number }>();
  const postMessage = Worker.prototype.postMessage;
  Worker.prototype.postMessage = new Proxy(postMessage, {
    apply(target, worker: Worker, args: unknown[]) {
      const record = records.get(worker);
      if (!record) return Reflect.apply(target, worker, args);
      const options = args[1] as Transferable[] | StructuredSerializeOptions | undefined;
      const transfers = Array.isArray(options) ? options : options?.transfer ?? [];
      record.metrics.transferredBytes = transfers.reduce<number>(
        (bytes, item) => bytes + (item instanceof ArrayBuffer ? item.byteLength : 0), 0,
      );
      record.posted = performance.now();
      Reflect.apply(target, worker, args);
      record.metrics.postMs = performance.now() - record.posted;
    },
  });
  window.Worker = new Proxy(Worker, {
    construct(target, args: [string | URL, WorkerOptions?]) {
      const started = performance.now();
      const worker = new target(...args);
      if (!active?.start) return worker;
      const metrics: WorkerMetrics = {
        script: new URL(args[0], location.href).pathname.split('/').at(-1) ?? '',
        constructMs: performance.now() - started,
      };
      active.workers.push(metrics);
      const record = { metrics, posted: started };
      records.set(worker, record);
      worker.addEventListener('message', ({ data }) => {
        metrics.roundTripMs = performance.now() - record.posted;
        if (Array.isArray(data?.placements)) metrics.placements = data.placements.length;
      }, { once: true });
      return worker;
    },
  });

  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (active?.start && this.download) active.finished = performance.now() - active.start;
    click.call(this);
  };
  window.benchmarkProbe = {
    arm(name, event) {
      drawn.clear();
      active = {
        name, start: 0, finished: 0, maxFrameGapMs: 0, longTaskMs: 0, longTaskCount: 0,
        jsHeapStartBytes: 0, jsHeapSampledPeakBytes: 0,
        imageDataAllocatedBytes: 0, largestImageDataBytes: 0, canvasUploadBytes: 0, canvasUploadCalls: 0,
        canvasUploadMs: 0, workers: [],
      };
      window.addEventListener(event, () => {
        if (!active) return;
        active.start = performance.now();
        active.jsHeapSampledPeakBytes = active.jsHeapStartBytes = heap();
      }, { capture: true, once: true });
    },
    async finish() {
      const sample = active;
      if (!sample?.start) throw new Error('The benchmark did not receive its starting event.');
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      sample.finished ||= performance.now() - sample.start;
      active = undefined;
      return sample;
    },
    hasCanvas: (label) => drawn.has(label),
  };
}

async function changeMapSize(page: Page, width: number, height: number) {
  const settings = page.getByRole('button', { name: 'Map settings', exact: true });
  await settings.click();
  await page.getByRole('spinbutton', { name: 'Width' }).fill(String(width));
  await page.getByRole('spinbutton', { name: 'Height' }).fill(String(height));
  const map = page.getByRole('img', { name: mapName });
  await expect(map).toHaveJSProperty('width', width);
  await expect(map).toHaveJSProperty('height', height);
}

async function artPoint(page: Page, label: string, position: { x: number; y: number }) {
  return page.getByRole('img', { name: label }).evaluate((element: HTMLCanvasElement, { x, y }) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left + (x + 0.5) * width / element.width, y: top + (y + 0.5) * height / element.height };
  }, position);
}

async function workerControls(page: Page, dense: ReturnType<typeof atlasFixture>, mapWorker: string, runs: number) {
  const request = {
    tileset: { config: dense.config, tiles: dense.tiles.map(({ id, labels, orientation }) => ({ id, labels, orientation })) },
    settings: { seed: 1, width: 1, height: 1 },
  };
  return page.evaluate(async ({ request, mapWorker, runs }) => {
    async function exchange(worker: Worker, value: unknown, transfer: Transferable[] = []) {
      let postMs = 0;
      const start = performance.now();
      const roundTripMs = await new Promise<number>((resolve, reject) => {
        worker.onmessage = () => resolve(performance.now() - start);
        worker.onerror = (error) => reject(new Error(error.message));
        worker.postMessage(value, transfer);
        postMs = performance.now() - start;
      });
      return { postMs, roundTripMs };
    }

    const mapUrl = new URL('assets/' + mapWorker, location.href);
    const createMapWorker = () => new Worker(mapUrl, { type: 'module' });
    const reused = createMapWorker();
    const echoUrl = URL.createObjectURL(new Blob([
      'self.onmessage = ({ data }) => self.postMessage(data, data instanceof ArrayBuffer ? [data] : []);',
    ], { type: 'text/javascript' }));
    const echo = new Worker(echoUrl);
    const freshMapWorker = [];
    const warmMapWorker = [];
    const clonePlacements = [];
    const cloneBuffer = [];
    const transferBuffer = [];
    const placements = Array.from({ length: 18_576 }, (_, index) => ({
      tileId: index % 2 ? 'H0' : 'V0', x: index % 192, y: Math.floor(index / 192),
    }));
    await exchange(reused, request);
    await exchange(echo, null);
    try {
      for (let run = 0; run < runs; run++) {
        const fresh = createMapWorker();
        try {
          freshMapWorker.push(await exchange(fresh, request));
        } finally {
          fresh.terminate();
        }
        warmMapWorker.push(await exchange(reused, request));
        clonePlacements.push(await exchange(echo, placements));
        cloneBuffer.push(await exchange(echo, new ArrayBuffer(36 * 1024 ** 2)));
        const buffer = new ArrayBuffer(36 * 1024 ** 2);
        transferBuffer.push(await exchange(echo, buffer, [buffer]));
        if (buffer.byteLength !== 0) throw new Error('The transfer control did not detach the sender buffer.');
      }
    } finally {
      reused.terminate();
      echo.terminate();
      URL.revokeObjectURL(echoUrl);
    }
    return { freshMapWorker, warmMapWorker, clonePlacements, cloneBuffer, transferBuffer };
  }, { request, mapWorker, runs });
}

test('editor workload samples', async ({ browser, page }) => {
  const samples: (Sample & { afterBackingStorageBytes: number; beforeBackingStorageBytes: number })[] = [];
  const session = await page.context().newCDPSession(page);
  const measure = async (name: string, event: string, run: () => Promise<void>, canvas?: string) => {
    const before = await session.send('Runtime.getHeapUsage');
    await page.evaluate(({ name, event }) => window.benchmarkProbe.arm(name, event), { name, event });
    await run();
    if (canvas) await page.waitForFunction((label) => window.benchmarkProbe.hasCanvas(label), canvas, { timeout: 15_000 });
    const sample = await page.evaluate(() => window.benchmarkProbe.finish());
    if (name !== 'atlas export') expect(sample.firstFrame).toBeDefined();
    const after = await session.send('Runtime.getHeapUsage');
    samples.push({
      ...sample,
      afterBackingStorageBytes: after.backingStorageSize,
      beforeBackingStorageBytes: before.backingStorageSize,
    });
  };
  const atlas = atlasFixture(128, 4, 2);
  const dense = atlasFixture(16, 1, 1);
  const artwork = page.getByRole('img', { name: atlasName });
  const input = page.locator('input[type=file]');
  const map = page.getByRole('img', { name: mapName });
  const mapButton = page.getByRole('navigation', { name: 'Workspace', exact: true }).getByRole('button', { name: 'Map', exact: true });
  const runs = Number(process.env.HERRINGBONE_BROWSER_RUNS ?? 5);
  expect(Number.isInteger(runs) && runs > 0).toBe(true);

  await page.addInitScript(installProbe);
  await page.goto('./');
  for (let run = 0; run <= runs; run++) {
    await measure(run === 0 ? 'atlas import (first)' : 'atlas import (repeat)', 'change', async () => {
      await input.setInputFiles(atlas.file);
      await expect(artwork).toHaveJSProperty('width', 1036);
      await expect(artwork).toBeVisible();
    }, atlasName);
  }
  for (let run = 0; run < runs; run++) {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await measure('atlas export', 'click', async () => {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Export PNG…' }).click(),
      ]);
      expect(download.suggestedFilename()).toBe('synthetic-128-edited.png');
      await download.delete();
    });
  }
  await measure('small map (first)', 'click', async () => {
    await mapButton.click();
    await expect(map).toBeVisible();
  }, mapName);
  const settings = page.getByRole('button', { name: 'Map settings', exact: true });
  await settings.click();
  const seed = page.getByRole('spinbutton', { name: 'Seed' });
  for (let run = 0; run < runs; run++) {
    await measure('small map (new seed)', 'input', async () => {
      await seed.fill(String(10 + run));
      await expect(map).toBeVisible();
    }, mapName);
  }
  await settings.click();
  await measure('dense atlas import', 'change', async () => {
    await input.setInputFiles(dense.file);
    await expect(artwork).toHaveJSProperty('width', 35);
  }, atlasName);
  await mapButton.click();
  await expect(map).toHaveJSProperty('width', 384);
  for (const [name, size] of [['medium', 1024], ['large', 3072]] as const) {
    await changeMapSize(page, size, size);
    for (let run = 0; run < runs; run++) {
      await measure(name + ' map (new seed)', 'input', async () => {
        await seed.fill(String(100 * size + run));
        await expect(map).toHaveJSProperty('width', size);
      }, mapName);
    }
    await settings.click();
  }

  for (let run = 0; run < runs; run++) {
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    const center = await artPoint(page, mapName, { x: 1536, y: 1536 });
    if (run === 0) await page.getByRole('button', { name: 'Tile outlines', exact: true }).click();
    await page.mouse.move(center.x, center.y);
    const zoomLabel = page.getByRole('status', { name: 'Zoom level' });
    const previousZoom = await zoomLabel.textContent();
    await measure('large map zoom', 'wheel', async () => {
      await page.mouse.wheel(0, -100);
      await expect(zoomLabel).not.toHaveText(previousZoom ?? '');
    });
    await page.mouse.down({ button: 'middle' });
    await measure('large map pan', 'pointermove', async () => {
      await page.mouse.move(center.x + 85, center.y - 60, { steps: 12 });
      await page.mouse.up({ button: 'middle' });
    });
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await page.keyboard.press('b');
    const paintPoint = await artPoint(page, mapName, { x: 1500 + run * 7, y: 1510 });
    await page.mouse.move(paintPoint.x, paintPoint.y);
    await measure('repeated map tile edit', 'pointerdown', () => page.mouse.click(paintPoint.x, paintPoint.y), mapName);
    await measure('repeated map tile undo', 'keydown', () => page.keyboard.press('Control+z'), mapName);
    await measure('repeated map tile redo', 'keydown', () => page.keyboard.press('Control+y'), mapName);
  }
  page.once('dialog', (dialog) => void dialog.accept());
  await input.setInputFiles(atlas.file);
  await expect(artwork).toHaveJSProperty('width', 1036);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const first = atlas.tiles[0]?.atlasBounds;
  const last = atlas.tiles[3]?.atlasBounds;
  if (!first || !last) throw new Error('The atlas fixture needs four horizontal tiles in its first row.');
  const from = await artPoint(page, atlasName, { x: first.x + 3, y: first.y + 21 });
  const to = await artPoint(page, atlasName, { x: last.x + last.width - 4, y: last.y + 21 });
  await page.keyboard.press('b');
  for (let run = 0; run < runs; run++) {
    await page.mouse.move(from.x, from.y);
    await measure('four-tile continuous pencil stroke', 'pointerdown', async () => {
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 18 });
      await page.mouse.up();
    }, atlasName);
    await measure('four-tile stroke undo', 'keydown', () => page.keyboard.press('Control+z'), atlasName);
    await measure('four-tile stroke redo', 'keydown', () => page.keyboard.press('Control+y'), atlasName);
    await page.keyboard.press('Control+z');
  }

  const selectionStart = await artPoint(page, atlasName, { x: first.x + 2, y: first.y + 2 });
  const selectionEnd = await artPoint(page, atlasName, { x: first.x + first.width - 3, y: first.y + first.height - 3 });
  for (let run = 0; run < runs; run++) {
    await page.keyboard.press('m');
    await page.mouse.move(selectionStart.x, selectionStart.y);
    await measure('large tile marquee', 'pointerdown', async () => {
      await page.mouse.down();
      await page.mouse.move(selectionEnd.x, selectionEnd.y, { steps: 12 });
      await page.mouse.up();
      await expect(page.locator('.artwork-selection')).toBeVisible();
    });
    await page.keyboard.press('g');
    await measure('large selected area flood fill', 'pointerdown', () => page.mouse.click(selectionStart.x + 4, selectionStart.y + 4), atlasName);
    await page.keyboard.press('Control+z');
  }

  const browserSession = await browser.newBrowserCDPSession();
  const { gpu } = await browserSession.send('SystemInfo.getInfo');
  const capabilities = await page.evaluate(async () => ({
    webgl2TextureSide: (() => {
      const context = document.createElement('canvas').getContext('webgl2');
      return context ? Number(context.getParameter(context.MAX_TEXTURE_SIZE)) : null;
    })(),
    webgpu: Boolean(await (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter()),
  }));
  const mapWorker = samples.flatMap(({ workers }) => workers).find(({ script }) => script.startsWith('map-generation.worker-'));
  if (!mapWorker) throw new Error('The map workflow did not run its worker.');
  const transfers = await workerControls(page, dense, mapWorker.script, runs);
  console.log(JSON.stringify({
    environment: {
      platform: platform(), release: release(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, ramBytes: totalmem(),
      node: process.version, chromium: browser.version(), gpu: gpu.devices, capabilities, viewport: page.viewportSize(),
    },
    fixtures: { atlasPngBytes: atlas.file.buffer.byteLength, densePngBytes: dense.file.buffer.byteLength },
    samples, transfers,
  }));
});
