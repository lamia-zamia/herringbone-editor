import {
  isConnectorMode, isOrientation, mapSlots, SLOT_INDICES,
  type ConnectorMode, type Orientation, type SixSlots, type SlotIndex, type Tile, type Tileset,
  type TilesetConfig,
} from './tileset';

export const SLOT_NAMES = ['a', 'b', 'c', 'd', 'e', 'f'] as const;

type CornerFamily = 0 | 1 | 2 | 3;

interface SlotGeometry<Family extends SlotIndex> {
  readonly family: Family;
  /** Boundary position in short-side units from the tile's top-left corner. */
  readonly position: readonly [number, number];
}

function slots<Family extends SlotIndex>(
  families: SixSlots<Family>,
  positions: SixSlots<readonly [number, number]>,
): SixSlots<SlotGeometry<Family>> {
  return mapSlots((slot) => ({ family: families[slot], position: positions[slot] }));
}

// docs/format.md#tiles-and-connectors
const SLOT_LAYOUTS = {
  corner: {
    H: slots<CornerFamily>([1, 2, 3, 0, 1, 2], [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]),
    V: slots<CornerFamily>([0, 3, 2, 1, 0, 3], [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]]),
  },
  edge: {
    H: slots([2, 3, 1, 4, 0, 2], [[0.5, 0], [1.5, 0], [0, 0.5], [2, 0.5], [0.5, 1], [1.5, 1]]),
    V: slots([0, 5, 1, 4, 5, 3], [[0.5, 0], [0, 0.5], [1, 0.5], [0, 1.5], [1, 1.5], [0.5, 2]]),
  },
};

export function slotLayout(mode: 'corner', orientation: Orientation): SixSlots<SlotGeometry<CornerFamily>>;
export function slotLayout(mode: ConnectorMode, orientation: Orientation): SixSlots<SlotGeometry<SlotIndex>>;
export function slotLayout(mode: ConnectorMode, orientation: Orientation): SixSlots<SlotGeometry<SlotIndex>> {
  if (!isConnectorMode(mode) || !isOrientation(orientation)) {
    throw new RangeError('A connector layout needs a valid mode and orientation.');
  }
  return SLOT_LAYOUTS[mode][orientation];
}

export function slotLabelCounts(config: TilesetConfig, orientation: Orientation): SixSlots<number> {
  if (config.mode === 'corner') {
    const geometry = slotLayout(config.mode, orientation);
    return mapSlots((slot) => config.labelCounts[geometry[slot].family]);
  }
  const geometry = slotLayout(config.mode, orientation);
  return mapSlots((slot) => config.labelCounts[geometry[slot].family]);
}

interface SlotReference {
  readonly tile: Tile;
  readonly slot: SlotIndex;
}

/** Finds other slots with the same family and label. See `neighbourPositions` for actual contacts. */
export function compatibleSlots(tileset: Tileset, tile: Tile, slot: SlotIndex): SlotReference[] {
  const { mode } = tileset.config;
  if (!SLOT_INDICES.includes(slot)) throw new RangeError('Invalid connector slot.');
  const family = slotLayout(mode, tile.orientation)[slot].family;
  const label = tile.labels[slot];
  const matches: SlotReference[] = [];
  for (const candidate of tileset.tiles) {
    const geometry = slotLayout(mode, candidate.orientation);
    for (const candidateSlot of SLOT_INDICES) {
      const isSelf = candidate.id === tile.id && candidateSlot === slot;
      if (!isSelf && geometry[candidateSlot].family === family && candidate.labels[candidateSlot] === label) {
        matches.push({ tile: candidate, slot: candidateSlot });
      }
    }
  }
  return matches;
}
