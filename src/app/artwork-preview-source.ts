import { blitImage, cropImage, rectFitsImage, type Rect, type RgbaImage } from '../core/rgba-image';
import type { ArtworkPreviewChange, ArtworkPreviewSource } from '../extension-api/editor-extension';
import { tileArtwork, type Artwork, type ArtworkPlacement, type ArtworkSurface } from './artwork';

const snapshots = new WeakMap<ArtworkPreviewSource, { surface: ArtworkSurface; artwork: Artwork }>();
const layouts = new WeakMap<ArtworkSurface, { version: symbol; byTile?: Map<string, ArtworkPlacement[]>; isolatedAreas?: readonly Rect[] }>();

function changedBounds(previous: RgbaImage, current: RgbaImage): Rect | undefined {
  if (previous === current) return;
  const currentSamples = new DataView(current.pixels.buffer, current.pixels.byteOffset, current.pixels.byteLength);
  const previousSamples = new DataView(previous.pixels.buffer, previous.pixels.byteOffset, previous.pixels.byteLength);
  let left = current.width;
  let top = current.height;
  let right = 0;
  let bottom = 0;
  for (let offset = 0; offset < current.pixels.length; offset += 4) {
    if (currentSamples.getUint32(offset) === previousSamples.getUint32(offset)) continue;
    const x = (offset / 4) % current.width;
    const y = Math.floor(offset / (4 * current.width));
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + 1);
    bottom = Math.max(bottom, y + 1);
  }
  if (left < right) return { x: left, y: top, width: right - left, height: bottom - top };
}

export function previewSource(surface: ArtworkSurface, artwork: Artwork, isolate = false): ArtworkPreviewSource {
  const { width, height, background, clearedAreas, placements } = surface;
  const layout = layouts.get(surface) ?? { version: Symbol() };
  layouts.set(surface, layout);
  let image: RgbaImage | undefined;
  function renderRegion(bounds: Rect): RgbaImage {
    if (!rectFitsImage(bounds, surface)) throw new RangeError('Preview region must fit inside the artwork.');
    const { x, y, width, height } = bounds;
    const image = { width, height, pixels: new Uint8Array(width * height * 4) };
    if (background && !isolate) blitImage(image, background, -x, -y);
    for (const rect of clearedAreas ?? []) {
      const left = Math.max(0, rect.x - x);
      const right = Math.min(width, rect.x + rect.width - x);
      if (left >= right) continue;
      for (let row = Math.max(0, rect.y - y); row < Math.min(height, rect.y + rect.height - y); row++) {
        image.pixels.fill(0, (row * width + left) * 4, (row * width + right) * 4);
      }
    }
    for (const { tile, rect } of placements) {
      if (rect.x >= x + width || rect.x + rect.width <= x || rect.y >= y + height || rect.y + rect.height <= y) continue;
      blitImage(image, tileArtwork(artwork, tile), rect.x - x, rect.y - y);
    }
    return image;
  }
  const source: ArtworkPreviewSource = {
    width, height,
    layoutVersion: layout.version,
    get payloadAreas() {
      return layout.isolatedAreas ??= placements.map(({ rect }) => rect);
    },
    get isolatedAreas() {
      return isolate ? this.payloadAreas : undefined;
    },
    readPixels() {
      return image ??= renderRegion({ x: 0, y: 0, width, height });
    },
    readRegion(bounds) {
      return image ? cropImage(image, bounds) : renderRegion(bounds);
    },
    changesSince(previous) {
      const before = snapshots.get(previous);
      if (!before || before.surface !== surface) return;
      if (before.artwork === artwork) return [];
      let byTile = layout.byTile;
      if (!byTile) {
        byTile = new Map();
        for (const placement of placements) {
          const entries = byTile.get(placement.tile.id);
          if (entries) entries.push(placement);
          else byTile.set(placement.tile.id, [placement]);
        }
        layout.byTile = byTile;
      }
      const changes: ArtworkPreviewChange[] = [];
      for (const tileId of new Set([...before.artwork.keys(), ...artwork.keys()])) {
        if (before.artwork.get(tileId) === artwork.get(tileId)) continue;
        const instances = byTile.get(tileId);
        const tile = instances?.[0]?.tile;
        if (!tile || !instances) continue;
        const pixels = tileArtwork(artwork, tile);
        const bounds = changedBounds(tileArtwork(before.artwork, tile), pixels);
        if (!bounds) continue;
        const affected = instances.flatMap(({ rect }) => {
          const x = Math.max(0, rect.x + bounds.x);
          const y = Math.max(0, rect.y + bounds.y);
          const right = Math.min(width, rect.x + bounds.x + bounds.width);
          const bottom = Math.min(height, rect.y + bounds.y + bounds.height);
          return x < right && y < bottom ? [{ rect: { x, y, width: right - x, height: bottom - y }, sourceX: x - rect.x, sourceY: y - rect.y }] : [];
        });
        changes.push({ tileId, pixels, bounds, placements: affected });
      }
      return changes;
    },
  };
  snapshots.set(source, { surface, artwork });
  return source;
}
