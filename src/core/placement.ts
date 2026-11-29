import { slotLayout } from './connectors';
import {
  isBoundedTileList, isTileConstraints, mapSlots, MAX_SHORT_SIDE, type ConnectorMode, type Orientation,
  type SixSlots, type TileConstraints,
} from './tileset';

export const MAX_PLACEMENT_COUNT = 1_000_000;
const MAX_PLACEMENT_COORDINATE = Math.floor(Number.MAX_SAFE_INTEGER / MAX_SHORT_SIDE) - 2;

export interface Placement {
  readonly tileId: string;
  /** Top-left corner in short-side units. */
  readonly x: number;
  readonly y: number;
}

/** Shared slot keys identify a vertex in corner mode or a unit edge in edge mode. */
export function slotPointKeys(mode: ConnectorMode, orientation: Orientation, x: number, y: number): SixSlots<string> {
  const geometry = slotLayout(mode, orientation);
  return mapSlots((slot) => {
    const [slotX, slotY] = geometry[slot].position;
    return latticePointKey(x + slotX, y + slotY);
  });
}

// Coordinates are multiples of 0.5, which print exactly.
export const latticePointKey = (x: number, y: number) => `${x},${y}`;

export function placedTiles<PlacedTile extends TileConstraints>(
  tileset: { readonly tiles: readonly PlacedTile[] },
  placements: readonly Placement[],
): { readonly tile: PlacedTile; readonly x: number; readonly y: number }[] {
  if (!tileset || !isBoundedTileList(tileset.tiles)
    || !Array.isArray(placements) || placements.length > MAX_PLACEMENT_COUNT) {
    throw new RangeError('The tileset or placement count is outside the supported range.');
  }
  const tilesById = new Map<string, PlacedTile>();
  for (const tile of tileset.tiles) {
    if (!isTileConstraints(tile) || tilesById.has(tile.id)) throw new RangeError('The tileset has an invalid or repeated tile.');
    tilesById.set(tile.id, tile);
  }
  return Array.from(placements, (placement: Placement | undefined) => {
    if (!placement || !Number.isSafeInteger(placement.x) || !Number.isSafeInteger(placement.y)
      || Math.abs(placement.x) > MAX_PLACEMENT_COORDINATE || Math.abs(placement.y) > MAX_PLACEMENT_COORDINATE) {
      throw new RangeError('A placement requires safe integer lattice coordinates.');
    }
    const { tileId, x, y } = placement;
    const tile = tilesById.get(tileId);
    if (!tile) {
      throw new RangeError('A placement refers to a tile missing from the tileset.');
    }
    return { tile, x, y };
  });
}
