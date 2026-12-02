import { placedTiles } from '../core/placement';
import type { Tileset } from '../core/tileset';
import type { ArtworkPreviewPlacementLayout } from '../extension-api/editor-extension';
import type { ArtworkSurface } from './artwork';

type PlacementTileset = Pick<Tileset, 'config' | 'tiles'>;
const placementSurfaces = new WeakMap<ArtworkPreviewPlacementLayout, { tileset: PlacementTileset; surface: ArtworkSurface }>();

export function placementSurface(tileset: PlacementTileset, layout: ArtworkPreviewPlacementLayout, atlas?: ArtworkSurface): ArtworkSurface {
  const cached = placementSurfaces.get(layout);
  if (cached?.tileset === tileset) return cached.surface;
  const { width, height, offsetY = 0 } = layout;
  const { shortSide } = tileset.config;
  const surface = {
    width, height,
    placements: (layout.placements === 'atlas' ? atlas?.placements ?? [] : placedTiles(tileset, layout.placements).map(({ tile, x, y }) => ({
      tile, rect: { x: x * shortSide, y: y * shortSide + offsetY, width: tile.pixels.width, height: tile.pixels.height },
    }))).filter(({ rect }) => rect.x < width && rect.y < height && rect.x + rect.width > 0 && rect.y + rect.height > 0),
  };
  placementSurfaces.set(layout, { tileset, surface });
  return surface;
}
