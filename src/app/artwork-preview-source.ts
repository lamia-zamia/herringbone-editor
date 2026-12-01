import { blitImage, type Rect, type RgbaImage } from '../core/rgba-image';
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
  const source: ArtworkPreviewSource = {
    width, height,
    layoutVersion: layout.version,
    isolatedAreas: isolate ? layout.isolatedAreas ??= placements.map(({ rect }) => rect) : undefined,
    readPixels() {
      if (image) return image;
      const pixels = (isolate ? undefined : background?.pixels.slice()) ?? new Uint8Array(width * height * 4);
      for (const rect of clearedAreas ?? []) {
        for (let y = rect.y; y < rect.y + rect.height; y++) {
          pixels.fill(0, (y * width + rect.x) * 4, (y * width + rect.x + rect.width) * 4);
        }
      }
      image = { width, height, pixels };
      for (const { tile, rect } of placements) blitImage(image, tileArtwork(artwork, tile), rect.x, rect.y);
      return image;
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
