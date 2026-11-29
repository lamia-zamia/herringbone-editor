import { SLOT_NAMES, slotLayout } from './connectors';
import type { Diagnostic } from './diagnostic';
import { placedTiles, slotPointKeys, type Placement } from './placement';
import { SLOT_INDICES, validateConfig, type SlotIndex, type TilesetConstraints } from './tileset';

interface PlacedSlot {
  readonly tileId: string;
  readonly slot: SlotIndex;
  readonly family: number;
  readonly label: number;
}

const describe = ({ tileId, slot, family, label }: PlacedSlot) => `${tileId} slot ${SLOT_NAMES[slot]} (family ${family}, label ${label})`;

/** Requires matching families and labels at every shared lattice point. */
export function validatePlacements(tileset: TilesetConstraints, placements: readonly Placement[]): Diagnostic[] {
  const configErrors = validateConfig(tileset?.config);
  if (configErrors.length) return configErrors;
  const { mode, shortSide } = tileset.config;
  let tiles: ReturnType<typeof placedTiles>;
  try {
    tiles = placedTiles(tileset, placements);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return [{ severity: 'error', code: 'contact.invalid-placement', message: error.message }];
  }
  const firstSlotAtPoint = new Map<string, PlacedSlot>();
  const diagnostics: Diagnostic[] = [];
  for (const { tile, x, y } of tiles) {
    const geometry = slotLayout(mode, tile.orientation);
    const keys = slotPointKeys(mode, tile.orientation, x, y);
    for (const slot of SLOT_INDICES) {
      const { family, position } = geometry[slot];
      const key = keys[slot];
      const placed: PlacedSlot = { tileId: tile.id, slot, family, label: tile.labels[slot] };
      const first = firstSlotAtPoint.get(key);
      if (!first) {
        firstSlotAtPoint.set(key, placed);
      } else if (first.family !== family || first.label !== placed.label) {
        diagnostics.push({
          severity: 'error',
          code: first.family !== family ? 'contact.family-mismatch' : 'contact.label-mismatch',
          message: `${describe(first)} meets ${describe(placed)} at pixel (${(x + position[0]) * shortSide}, ${(y + position[1]) * shortSide}).`,
        });
      }
    }
  }
  return diagnostics;
}
