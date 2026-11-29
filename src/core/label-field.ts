import { slotPointKeys } from './placement';
import { mapSlots, SLOT_INDICES, type ConnectorMode, type Orientation, type SixSlots, type TileConstraints, type TileLabels } from './tileset';

/** Label fixed at each lattice point, keyed by `latticePointKey`. An absent point is STB's -1 and matches anything. */
export type LabelField = Map<string, number>;

export function fixTileLabels(field: LabelField, mode: ConnectorMode, tile: TileConstraints, x: number, y: number): void {
  const keys = slotPointKeys(mode, tile.orientation, x, y);
  for (const slot of SLOT_INDICES) field.set(keys[slot], tile.labels[slot]);
}

export type FixedLabels = SixSlots<number | undefined>;

export function fixedLabelsAt(field: LabelField, mode: ConnectorMode, orientation: Orientation, x: number, y: number): FixedLabels {
  const keys = slotPointKeys(mode, orientation, x, y);
  return mapSlots((slot) => field.get(keys[slot]));
}

export function matchesLabels(labels: TileLabels, fixed: FixedLabels): boolean {
  return SLOT_INDICES.every((slot) => fixed[slot] === undefined || fixed[slot] === labels[slot]);
}
