import { fixedLabelsAt, fixTileLabels, matchesLabels, type LabelField } from './label-field';
import { slotPointKeys } from './placement';
import { SLOT_INDICES, type ConnectorMode, type Orientation, type SlotIndex, type Tile, type Tileset } from './tileset';

export interface SlotContact {
  readonly slot: SlotIndex;
  readonly neighbourSlot: SlotIndex;
}

export interface NeighbourPosition {
  readonly orientation: Orientation;
  /** Top-left corner relative to the centre tile's, in short-side units. */
  readonly x: number;
  readonly y: number;
  /** Slots at shared lattice points, in the centre's slot order: the shared unit edge in edge mode, its two end vertices in corner mode. */
  readonly contacts: readonly SlotContact[];
}

/** STB's herringbone: H tiles start where (x − y) mod 4 is 0, V tiles where it is 3 (docs/format.md#generation-reference-stb-v07). */
export function latticeOrientationAt(x: number, y: number): Orientation | null {
  const phase = (((x - y) % 4) + 4) % 4;
  return phase === 0 ? 'H' : phase === 3 ? 'V' : null;
}

// Tiles are at most two short sides long, so a touching tile starts within two units of the centre's corner.
const NEIGHBOUR_REACH = 2;

/** Every lattice position whose tile shares a slot point with a tile of this orientation, in row order. */
export function neighbourPositions(mode: ConnectorMode, orientation: Orientation): NeighbourPosition[] {
  const originX = orientation === 'H' ? 0 : 3;
  const centreKeys = slotPointKeys(mode, orientation, originX, 0);
  const positions: NeighbourPosition[] = [];
  for (let y = -NEIGHBOUR_REACH; y <= NEIGHBOUR_REACH; y++) {
    for (let x = -NEIGHBOUR_REACH; x <= NEIGHBOUR_REACH; x++) {
      const neighbourOrientation = latticeOrientationAt(originX + x, y);
      if (!neighbourOrientation || (x === 0 && y === 0)) {
        continue;
      }
      const neighbourKeys = slotPointKeys(mode, neighbourOrientation, originX + x, y);
      const contacts = SLOT_INDICES.flatMap((slot) => {
        const neighbourSlot = SLOT_INDICES.find((candidate) => neighbourKeys[candidate] === centreKeys[slot]);
        return neighbourSlot === undefined ? [] : [{ slot, neighbourSlot }];
      });
      if (contacts.length > 0) {
        positions.push({ orientation: neighbourOrientation, x, y, contacts });
      }
    }
  }
  return positions;
}

function centreField(tileset: Tileset, tile: Tile): LabelField {
  const field: LabelField = new Map();
  fixTileLabels(field, tileset.config.mode, tile, 0, 0);
  return field;
}

/** Lists candidates that fit the centre and suggests one that also fits earlier suggestions. */
export function neighbourChoices(tileset: Tileset, tile: Tile, positions: readonly NeighbourPosition[]) {
  const { mode } = tileset.config;
  const centre = centreField(tileset, tile);
  const surroundings = new Map(centre);
  return positions.map((position) => {
    const { orientation, x, y } = position;
    const fixed = fixedLabelsAt(centre, mode, orientation, x, y);
    const candidates = tileset.tiles.filter((candidate) => candidate.orientation === orientation && matchesLabels(candidate.labels, fixed));
    const surrounded = fixedLabelsAt(surroundings, mode, orientation, x, y);
    const suggested = candidates.find((candidate) => matchesLabels(candidate.labels, surrounded)) ?? null;
    if (suggested) fixTileLabels(surroundings, mode, suggested, x, y);
    return { position, candidates, suggested };
  });
}
