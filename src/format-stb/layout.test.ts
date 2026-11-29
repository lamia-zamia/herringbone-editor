import { describe, expect, it } from 'vitest';
import { SLOT_INDICES, validateConfig, type TilesetConfig } from '../core/tileset';
import { mulberry32 } from '../generator/random';
import { atlasLayout, enumerateSlots } from './layout';

describe('atlas layout', () => {
  it('reports non-numeric counts without coercing their values', () => {
    expect(validateConfig({
      mode: 'corner', shortSide: 2, variantsX: 1, variantsY: 1, labelCounts: [{ toString: null }, 1, 1, 1],
    })).toMatchObject([{ code: 'config.label-count' }]);
  });

  it('matches the reference dimensions and unique slot addresses over randomized layouts', () => {
    const random = mulberry32(0xe763);
    const labelCount = () => 1 + random() % 3;
    for (let run = 0; run < 32; run++) {
      const counts = [labelCount(), labelCount(), labelCount(), labelCount(), labelCount(), labelCount()] as const;
      const [first, second, third, fourth, fifth, sixth] = counts;
      const n = 1 + random() % 16;
      const vx = 1 + random() % 2;
      const vy = 1 + random() % 2;
      const settings = { shortSide: n, variantsX: vx, variantsY: vy };
      const config: TilesetConfig = run % 2 === 0
        ? { ...settings, mode: 'corner', labelCounts: [first, second, third, fourth] }
        : { ...settings, mode: 'edge', labelCounts: counts };
      const [horizontalColumns, horizontalRows, verticalColumns, verticalRows] = config.mode === 'corner'
        ? [second * third * fourth * vx, first * second * third * vy, first * fourth * third * vy, second * first * fourth * vx]
        : [first * second * third * vx, fourth * fifth * third * vy, first * sixth * second * vy, fourth * fifth * sixth * vx];
      const horizontalWidth = 2 * n + 3;
      const horizontalHeight = n + 3;
      const layout = atlasLayout(config);
      expect([layout.minimumWidth, layout.minimumHeight]).toEqual([
        Math.max(horizontalColumns * horizontalWidth, verticalColumns * horizontalHeight),
        4 + horizontalRows * horizontalHeight + verticalRows * horizontalWidth,
      ]);
      const slots = enumerateSlots(config);
      expect(slots).toHaveLength(horizontalColumns * horizontalRows + verticalColumns * verticalRows);
      const addresses = new Set<string>();
      const horizontalCount = horizontalColumns * horizontalRows;
      for (const [index, slot] of slots.entries()) {
        const horizontal = index < horizontalCount;
        const rowWidth = horizontal ? horizontalColumns : verticalColumns;
        const localIndex = horizontal ? index : index - horizontalCount;
        const x = 1 + localIndex % rowWidth * (horizontal ? horizontalWidth : horizontalHeight);
        const y = (horizontal ? 3 : 5 + horizontalRows * horizontalHeight)
          + Math.floor(localIndex / rowWidth) * (horizontal ? horizontalHeight : horizontalWidth);
        expect(slot.orientation).toBe(horizontal ? 'H' : 'V');
        expect(slot.index).toBe(localIndex);
        expect(slot.bounds).toEqual({ x, y, width: horizontal ? 2 * n : n, height: horizontal ? n : 2 * n });
        const families = config.mode === 'corner'
          ? horizontal ? [1, 2, 3, 0, 1, 2] as const : [0, 3, 2, 1, 0, 3] as const
          : horizontal ? [2, 3, 1, 4, 0, 2] as const : [0, 5, 1, 4, 5, 3] as const;
        expect(SLOT_INDICES.every((connector) => slot.labels[connector] >= 0 && slot.labels[connector] < counts[families[connector]])).toBe(true);
        expect(slot.variantX >= 0 && slot.variantX < vx && slot.variantY >= 0 && slot.variantY < vy).toBe(true);
        addresses.add([slot.orientation, ...slot.labels, slot.variantX, slot.variantY].join(','));
      }
      expect(addresses.size).toBe(slots.length);
    }
  });
});
