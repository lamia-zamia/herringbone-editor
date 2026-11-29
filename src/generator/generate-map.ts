import { SLOT_NAMES, slotLabelCounts } from '../core/connectors';
import type { Diagnostic } from '../core/diagnostic';
import { fixedLabelsAt, fixTileLabels, type FixedLabels, type LabelField } from '../core/label-field';
import { latticePointKey, MAX_PLACEMENT_COUNT, type Placement } from '../core/placement';
import { imageDimensionsFitBudget } from '../core/rgba-image';
import {
  isBoundedTileList, isTileConstraints, SLOT_INDICES, validateConfig,
  type Orientation, type TileConstraints, type TilesetConfig, type TilesetConstraints,
} from '../core/tileset';

/** Output size in pixels. */
export interface MapSize {
  readonly width: number;
  readonly height: number;
}

export interface GenerationResult {
  /** In choice order, including tiles that are chosen but fall entirely outside the map, as upstream does. */
  readonly placements: readonly Placement[];
  readonly diagnostics: readonly Diagnostic[];
}

/** Returns a non-negative integer; STB uses `rand() >> 4`. */
export type RandomSource = () => number;

const LABEL_BITS = 5;
const LABEL_MASK = (1 << LABEL_BITS) - 1;
class InvalidRandomSource extends Error {}

function candidateIndex(tiles: readonly TileConstraints[]) {
  const byOrientation: Record<Orientation, { tile: TileConstraints; packed: number }[]> = { H: [], V: [] };
  const indexes: Record<Orientation, Map<number, Map<number, TileConstraints[]>>> = { H: new Map(), V: new Map() };
  for (const tile of tiles) {
    const packed = SLOT_INDICES.reduce<number>((key, slot) => key | (tile.labels[slot] << (slot * LABEL_BITS)), 0);
    byOrientation[tile.orientation].push({ tile, packed });
  }
  return (orientation: Orientation, fixed: FixedLabels): readonly TileConstraints[] => {
    let mask = 0;
    let key = 0;
    for (const slot of SLOT_INDICES) {
      const label = fixed[slot];
      if (label === undefined) continue;
      mask |= LABEL_MASK << (slot * LABEL_BITS);
      key |= label << (slot * LABEL_BITS);
    }

    // Index fixed-slot patterns on demand and keep tiles in insertion order.
    let buckets = indexes[orientation].get(mask);
    if (!buckets) {
      buckets = new Map();
      for (const { tile, packed } of byOrientation[orientation]) {
        const signature = packed & mask;
        const candidates = buckets.get(signature);
        if (candidates) candidates.push(tile);
        else buckets.set(signature, [tile]);
      }
      indexes[orientation].set(mask, buckets);
    }
    return buckets.get(key) ?? [];
  };
}

function invalidGeneration(code: string, message: string): GenerationResult {
  return { placements: [], diagnostics: [{ severity: 'error', code, message }] };
}

/** Runs STB v0.7's traversal and stops at the first position where no tile fits. */
export function generateMap(tileset: TilesetConstraints, size: MapSize, random: RandomSource): GenerationResult {
  const [configError] = validateConfig(tileset?.config);
  if (configError) return invalidGeneration('generation.invalid-config', configError.message);
  const { config } = tileset;
  const { shortSide } = config;
  if (!size || !Number.isSafeInteger(size.width) || size.width < 1 || !Number.isSafeInteger(size.height) || size.height < 1) {
    return invalidGeneration('generation.invalid-size', 'Map dimensions must be positive integers.');
  }
  if (!imageDimensionsFitBudget(size.width, size.height)) {
    return invalidGeneration('generation.size-limit', 'The map exceeds the image dimensions budget.');
  }
  const columns = Math.floor(size.width / shortSide) + 6;
  const rows = Math.floor(size.height / shortSide) + 6;
  if (columns * rows > MAX_PLACEMENT_COUNT) {
    return invalidGeneration('generation.size-limit', `The map lattice exceeds the ${MAX_PLACEMENT_COUNT.toLocaleString('en-US')}-cell generation limit.`);
  }
  if (!isBoundedTileList(tileset.tiles)) {
    return invalidGeneration('generation.invalid-tile', 'The tile collection exceeds the supported range.');
  }
  if (typeof random !== 'function') return invalidGeneration('generation.invalid-random-source', 'Generation requires a random source.');
  const counts = { H: slotLabelCounts(config, 'H'), V: slotLabelCounts(config, 'V') };
  const tileIds = new Set<string>();
  for (const tile of tileset.tiles) {
    if (!isTileConstraints(tile) || tileIds.has(tile.id)) {
      return invalidGeneration('generation.invalid-tile', 'A tile has a missing or duplicate ID, invalid orientation, or invalid connector labels.');
    }
    const labelCounts = counts[tile.orientation];
    if (SLOT_INDICES.some((slot) => tile.labels[slot] >= labelCounts[slot])) {
      return invalidGeneration('generation.invalid-tile', `Tile ${tile.id} has a connector label outside its family range.`);
    }
    tileIds.add(tile.id);
  }
  const draw = () => {
    let value: number;
    try {
      value = random();
    } catch (error) {
      throw new InvalidRandomSource('The random source failed.', { cause: error });
    }
    if (!Number.isSafeInteger(value) || value < 0) throw new InvalidRandomSource('The random source must return nonnegative safe integers.');
    return value;
  };
  try {
    return choosePlacements(tileset, size, columns, rows, draw);
  } catch (error) {
    if (!(error instanceof InvalidRandomSource)) throw error;
    return invalidGeneration('generation.invalid-random-source', error.message);
  }
}

function choosePlacements(tileset: TilesetConstraints, size: MapSize, columns: number, rows: number, random: RandomSource): GenerationResult {
  const { config } = tileset;
  const { mode, shortSide } = config;
  const lookup = candidateIndex(tileset.tiles);
  const labels: LabelField = config.mode === 'corner'
    ? cornerField(config.labelCounts, columns, rows, random)
    : new Map();
  const placements: Placement[] = [];

  const place = (orientation: Orientation, x: number, y: number): Diagnostic | null => {
    const fixed = fixedLabelsAt(labels, mode, orientation, x, y);
    const candidates = lookup(orientation, fixed);
    const tile = candidates.length === 0 ? undefined : candidates[random() % candidates.length];
    if (!tile) {
      const wanted = SLOT_INDICES.map((slot) => `${SLOT_NAMES[slot]}=${fixed[slot] ?? 'any'}`).join(' ');
      return {
        severity: 'error',
        code: 'generation.no-matching-tile',
        message: `No ${orientation} tile has ${wanted}, needed at pixel (${x * shortSide}, ${y * shortSide}). Generation stopped there.`,
      };
    }
    fixTileLabels(labels, mode, tile, x, y);
    placements.push({ tileId: tile.id, x, y });
    return null;
  };

  for (let row = -1; row * shortSide < size.height; row++) {
    const phase = row & 3;
    for (let column = phase === 0 ? 0 : phase - 4; column * shortSide < size.width; column += 4) {
      const failure = (column >= -2 && row >= 0 ? place('H', column, row) : null)
        ?? ((column + 3) * shortSide < size.width ? place('V', column + 3, row) : null);
      if (failure) {
        return { placements, diagnostics: [failure] };
      }
    }
  }
  return { placements, diagnostics: [] };
}

/** Upstream's corner grid: cell [j][i] is lattice vertex (i-2, j-2), filled and de-repeated before any tile is chosen. */
function cornerField(labelCounts: Extract<TilesetConfig, { mode: 'corner' }>['labelCounts'], columns: number, rows: number, random: RandomSource): LabelField {
  const countAt = (column: number, row: number) => {
    const family = (column - row + 1) & 3;
    switch (family) {
      case 0: return labelCounts[0];
      case 1: return labelCounts[1];
      case 2: return labelCounts[2];
      default: return labelCounts[3];
    }
  };
  const cells = new DataView(new ArrayBuffer(columns * rows));
  const offset = (column: number, row: number) => row * columns + column;
  const valueAt = (column: number, row: number) => cells.getUint8(offset(column, row));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      cells.setUint8(offset(i, j), random() % countAt(i, j));
    }
  }
  const matches = (i: number, j: number) => valueAt(i, j) === valueAt(i + 1, j + 1);
  const recolour = (i: number, j: number) => {
    const count = countAt(i, j);
    if (count > 1) {
      cells.setUint8(offset(i, j), (valueAt(i, j) + 1 + (random() % (count - 1))) % count);
    }
  };
  for (let j = 0; j < rows - 3; j++) {
    for (let i = 0; i < columns - 3; i++) {
      if (matches(i, j) && matches(i, j + 1) && matches(i, j + 2) && matches(i + 1, j) && matches(i + 1, j + 1) && matches(i + 1, j + 2)) {
        recolour(i + 1, j + 1);
      }
      if (matches(i, j) && matches(i + 1, j) && matches(i + 2, j) && matches(i, j + 1) && matches(i + 1, j + 1) && matches(i + 2, j + 1)) {
        recolour(i + 2, j + 1);
      }
    }
  }
  const field: LabelField = new Map();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) field.set(latticePointKey(i - 2, j - 2), valueAt(i, j));
  }
  return field;
}
