import type { Tileset } from '../core/tileset';
import type { ArtworkSurface } from './ArtworkCanvas';

export function atlasArtworkSurface(tileset: Tileset, base: Tileset): ArtworkSurface {
  const atlas = tileset.sourceAtlas;
  const activeIds = new Set(tileset.tiles.map(({ id }) => id));
  return {
    width: atlas.width,
    height: atlas.height,
    background: atlas,
    placements: tileset.tiles.map((tile) => ({ tile, rect: tile.atlasBounds })),
    clearedAreas: base.tiles.filter(({ id }) => !activeIds.has(id)).map(({ atlasBounds }) => atlasBounds),
  };
}
