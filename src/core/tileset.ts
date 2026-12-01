import type { Diagnostic } from './diagnostic';
import type { Rect, RgbaImage } from './rgba-image';

export type ConnectorMode = 'corner' | 'edge';
export type Orientation = 'H' | 'V';

export type SixSlots<Value> = readonly [Value, Value, Value, Value, Value, Value];
export type SlotIndex = typeof SLOT_INDICES[number];
export type TileLabels = SixSlots<number>;
type CornerFamilyCounts = readonly [number, number, number, number];
type EdgeFamilyCounts = SixSlots<number>;

export const SLOT_INDICES = [0, 1, 2, 3, 4, 5] as const;
export const CONNECTOR_FAMILY_COUNTS = { corner: 4, edge: 6 } as const;
export const MAX_LABEL_COUNT = 32;
export const MAX_VARIANTS = 64;
export const MAX_SHORT_SIDE = 255;
export const MAX_TILE_COUNT = 8192;

export const isBoundedTileList = (tiles: unknown): boolean => Array.isArray(tiles) && tiles.length <= MAX_TILE_COUNT;

export const mapSlots = <Value>(valueAt: (slot: SlotIndex) => Value): SixSlots<Value> =>
  [valueAt(0), valueAt(1), valueAt(2), valueAt(3), valueAt(4), valueAt(5)];

export const isOrientation = (value: unknown): value is Orientation => value === 'H' || value === 'V';
export const isConnectorMode = (value: unknown): value is ConnectorMode => value === 'corner' || value === 'edge';

export function tileDimensions(orientation: Orientation, shortSide: number) {
  if (!isOrientation(orientation) || !integerInRange(shortSide, 1, MAX_SHORT_SIDE)) {
    throw new RangeError('A tile needs a valid orientation and short side.');
  }
  return orientation === 'H'
    ? { width: 2 * shortSide, height: shortSide }
    : { width: shortSide, height: 2 * shortSide };
}

interface TilesetSettings {
  readonly shortSide: number;
  readonly variantsX: number;
  readonly variantsY: number;
}

export type TilesetConfig = TilesetSettings & (
  | { readonly mode: 'corner'; readonly labelCounts: CornerFamilyCounts }
  | { readonly mode: 'edge'; readonly labelCounts: EdgeFamilyCounts }
);

export interface TileConstraints {
  readonly id: string;
  readonly orientation: Orientation;
  readonly labels: TileLabels;
}

export interface Tile extends TileConstraints {
  readonly variantX: number;
  readonly variantY: number;
  readonly pixels: RgbaImage;
  readonly atlasBounds: Rect;
}

export interface TilesetConstraints {
  readonly config: TilesetConfig;
  readonly tiles: readonly TileConstraints[];
}

export interface Tileset extends TilesetConstraints {
  readonly tiles: readonly Tile[];
  readonly sourceAtlas: RgbaImage;
}

function integerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

export function isTileLabels(value: unknown): value is TileLabels {
  return Array.isArray(value) && value.length === SLOT_INDICES.length
    && SLOT_INDICES.every((slot) => integerInRange(value[slot], 0, Number.MAX_SAFE_INTEGER));
}

export function isTileConstraints(value: unknown): value is TileConstraints {
  return value !== null && typeof value === 'object'
    && 'id' in value && typeof value.id === 'string' && value.id.length > 0
    && 'orientation' in value && isOrientation(value.orientation)
    && 'labels' in value && isTileLabels(value.labels);
}

export function isTileIdCursor(value: unknown, sourceIds: Iterable<string>): value is number {
  if (!integerInRange(value, 0, Number.MAX_SAFE_INTEGER)) return false;
  for (const id of sourceIds) {
    if (typeof id !== 'string') return false;
    const allocated = /^tile-(\d+)$/.exec(id)?.[1];
    if (allocated !== undefined && Number(allocated) >= value) return false;
  }
  return true;
}

// Stricter than STB's loader, which permits zero counts and omits some families.
export function validateConfig(config: unknown): Diagnostic[] {
  if (config === null || typeof config !== 'object'
    || !('mode' in config) || !('labelCounts' in config)
    || !('shortSide' in config) || !('variantsX' in config) || !('variantsY' in config)) {
    return [{ severity: 'error', code: 'config.shape', message: 'The tileset configuration is incomplete.' }];
  }

  const diagnostics: Diagnostic[] = [];
  const report = (code: string, message: string) => diagnostics.push({ severity: 'error', code, message });
  const { mode, labelCounts, variantsX, variantsY, shortSide } = config;
  if (!isConnectorMode(mode)) {
    report('config.mode', 'Unsupported connector mode.');
  } else {
    const familyCount = CONNECTOR_FAMILY_COUNTS[mode];
    if (!Array.isArray(labelCounts) || labelCounts.length !== familyCount) {
      report('config.families', `The ${mode} mode requires ${familyCount} connector families.`);
    } else {
      for (const [family, count] of labelCounts.entries()) {
        if (!integerInRange(count, 1, MAX_LABEL_COUNT)) {
          report('config.label-count', typeof count === 'number'
            ? `Family ${family} has ${count} labels. The editor supports 1–${MAX_LABEL_COUNT} labels per family.`
            : `Family ${family} must have a numeric label count from 1 to ${MAX_LABEL_COUNT}.`);
        }
      }
    }
  }
  for (const [axis, count] of [['X', variantsX], ['Y', variantsY]]) {
    if (!integerInRange(count, 1, MAX_VARIANTS)) {
      report('config.variant-count', `Variation count ${axis} must be 1–${MAX_VARIANTS}.`);
    }
  }
  if (!integerInRange(shortSide, 1, MAX_SHORT_SIDE)) {
    report('config.short-side', `Short side must be 1–${MAX_SHORT_SIDE} pixels.`);
  }
  return diagnostics;
}

export const isTilesetConfig = (value: unknown): value is TilesetConfig => validateConfig(value).length === 0;
