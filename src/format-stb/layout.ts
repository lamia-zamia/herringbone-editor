import { slotLabelCounts } from '../core/connectors';
import { imageDimensionsFitBudget, MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE, type Rect } from '../core/rgba-image';
import {
  MAX_TILE_COUNT, SLOT_INDICES, tileDimensions, validateConfig,
  type ConnectorMode, type Orientation, type SixSlots, type SlotIndex, type TileLabels, type TilesetConfig,
} from '../core/tileset';

// STB stbhw__process_template fixes these three slots per row, outermost loop first.
const ROW_SLOTS: Record<ConnectorMode, Record<Orientation, readonly SlotIndex[]>> = {
  corner: { H: [5, 4, 3], V: [5, 4, 3] },
  edge: { H: [1, 3, 5], V: [5, 3, 1] },
};
const ORIENTATIONS = ['H', 'V'] as const;

interface BlockShape {
  readonly rowSlots: readonly SlotIndex[];
  readonly columnSlots: readonly SlotIndex[];
  readonly labelCounts: SixSlots<number>;
  readonly rowVariants: number;
  readonly columnCombinations: number;
  readonly rows: number;
  readonly columns: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
}

export interface AtlasLayout {
  readonly blocks: Readonly<Record<Orientation, BlockShape>>;
  readonly minimumWidth: number;
  readonly minimumHeight: number;
}

export interface AtlasSlot {
  readonly orientation: Orientation;
  readonly index: number;
  readonly bounds: Rect;
  readonly labels: TileLabels;
  readonly variantX: number;
  readonly variantY: number;
}

export const atlasSlotId = ({ orientation, index }: AtlasSlot) => orientation + index;

export const atlasSlotCount = ({ blocks }: AtlasLayout) => blocks.H.columns * blocks.H.rows + blocks.V.columns * blocks.V.rows;

export function layoutBudgetError(layout: AtlasLayout): string | null {
  const { minimumWidth, minimumHeight } = layout;
  const tileCount = atlasSlotCount(layout);
  if (imageDimensionsFitBudget(minimumWidth, minimumHeight) && tileCount <= MAX_TILE_COUNT) return null;
  return 'The target layout needs ' + minimumWidth + '×' + minimumHeight + ' pixels and ' + tileCount
    + ' slots. The authoring limits are ' + MAX_IMAGE_SIDE + ' pixels per side, '
    + MAX_IMAGE_PIXELS.toLocaleString('en-US') + ' pixels total, and a ' + MAX_TILE_COUNT + '-slot limit.';
}

function blockShape(config: TilesetConfig, orientation: Orientation): BlockShape {
  const labelCounts = slotLabelCounts(config, orientation);
  const product = (slots: readonly SlotIndex[]) => slots.reduce<number>((total, slot) => total * labelCounts[slot], 1);
  const rowSlots = ROW_SLOTS[config.mode][orientation].slice().reverse();
  const columnSlots = SLOT_INDICES.filter((slot) => !rowSlots.includes(slot));
  const horizontal = orientation === 'H';
  const rowVariants = horizontal ? config.variantsY : config.variantsX;
  const columnCombinations = product(columnSlots);
  const { width: tileWidth, height: tileHeight } = tileDimensions(orientation, config.shortSide);
  return {
    rowSlots,
    columnSlots,
    labelCounts,
    rowVariants,
    columnCombinations,
    rows: product(rowSlots) * rowVariants,
    columns: columnCombinations * (horizontal ? config.variantsX : config.variantsY),
    tileWidth,
    tileHeight,
  };
}

// A payload starts one pixel inside a slot whose pitch is three pixels larger.
const slotPitch = (tileSize: number) => tileSize + 3;

export function atlasLayout(config: TilesetConfig): AtlasLayout {
  const [error] = validateConfig(config);
  if (error) throw new RangeError(error.message);
  const horizontal = blockShape(config, 'H');
  const vertical = blockShape(config, 'V');
  return {
    blocks: { H: horizontal, V: vertical },
    minimumWidth: Math.max(horizontal.columns * slotPitch(horizontal.tileWidth), vertical.columns * slotPitch(vertical.tileWidth)),
    minimumHeight: 4 + horizontal.rows * slotPitch(horizontal.tileHeight) + vertical.rows * slotPitch(vertical.tileHeight),
  };
}

type MutableLabels = [number, number, number, number, number, number];

function decodeLabels(rank: number, fastestFirst: readonly SlotIndex[], counts: SixSlots<number>, labels: MutableLabels): void {
  for (const slot of fastestFirst) {
    const count = counts[slot];
    labels[slot] = rank % count;
    rank = Math.floor(rank / count);
  }
}

export function enumerateSlots(config: TilesetConfig): AtlasSlot[] {
  const layout = atlasLayout(config);
  const error = layoutBudgetError(layout);
  if (error) throw new RangeError(error);
  const atlasSlots: AtlasSlot[] = [];
  let y = 2;
  for (const orientation of ORIENTATIONS) {
    const { rowSlots, columnSlots, labelCounts, rowVariants, columnCombinations, rows, columns, tileWidth, tileHeight } = layout.blocks[orientation];
    let index = 0;
    for (let row = 0; row < rows; row++) {
      const rowVariant = row % rowVariants;
      const rowLabels: MutableLabels = [0, 0, 0, 0, 0, 0];
      decodeLabels(Math.floor(row / rowVariants), rowSlots, labelCounts, rowLabels);
      for (let column = 0; column < columns; column++) {
        const columnVariant = Math.floor(column / columnCombinations);
        const labels: MutableLabels = [...rowLabels];
        decodeLabels(column % columnCombinations, columnSlots, labelCounts, labels);
        atlasSlots.push({
          orientation,
          index: index++,
          bounds: { x: 1 + column * slotPitch(tileWidth), y: y + 1, width: tileWidth, height: tileHeight },
          labels,
          variantX: orientation === 'H' ? columnVariant : rowVariant,
          variantY: orientation === 'H' ? rowVariant : columnVariant,
        });
      }
      y += slotPitch(tileHeight);
    }
    y += 2;
  }
  return atlasSlots;
}
