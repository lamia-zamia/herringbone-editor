import { describe, expect, it } from 'vitest';
import type { Placement } from './placement';
import type { ConnectorMode, Orientation, TileLabels, TilesetConstraints } from './tileset';
import { validatePlacements } from './validate-placements';

const SHORT_SIDE = 4;
function tileset(mode: ConnectorMode, tiles: [string, Orientation, TileLabels][]): TilesetConstraints {
  const settings = { shortSide: SHORT_SIDE, variantsX: 1, variantsY: 1 };
  return {
    config: mode === 'corner'
      ? { ...settings, mode, labelCounts: [2, 2, 2, 2] }
      : { ...settings, mode, labelCounts: [2, 2, 2, 2, 2, 2] },
    tiles: tiles.map(([id, orientation, labels]) => ({ id, orientation, labels })),
  };
}

const codes = (set: TilesetConstraints, placements: readonly Placement[]) => validatePlacements(set, placements).map((diagnostic) => diagnostic.code);

// The first H and V share vertices (2,0) and (2,1). The second H also meets (2,1) at slot b.
describe('validatePlacements, corner mode', () => {
  const horizontal: [string, Orientation, TileLabels] = ['H0', 'H', [0, 0, 1, 0, 0, 1]];
  const placements = [
    { tileId: 'H0', x: 0, y: 0 },
    { tileId: 'V0', x: 2, y: -1 },
  ] as const satisfies readonly Placement[];

  it('accepts matching shared vertices', () => {
    expect(codes(tileset('corner', [horizontal, ['V0', 'V', [0, 1, 1, 0, 0, 0]]]), placements)).toEqual([]);
  });

  it('reports a label mismatch with its pixel position', () => {
    const diagnostics = validatePlacements(tileset('corner', [horizontal, ['V0', 'V', [0, 0, 1, 0, 0, 0]]]), placements);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['contact.label-mismatch']);
    expect(diagnostics[0]?.message).toContain('pixel (8, 0)');
  });

  it('checks the third tile at a junction', () => {
    const set = tileset('corner', [horizontal, ['V0', 'V', [0, 1, 1, 0, 0, 0]], ['H1', 'H', [0, 0, 0, 0, 0, 0]]]);
    const junction = [...placements, { tileId: 'H1', x: 1, y: 1 }];
    expect(codes(set, junction)).toEqual(['contact.label-mismatch']);
  });

  it('reports family mismatches for a tile off the herringbone lattice', () => {
    const set = tileset('corner', [horizontal, ['V0', 'V', [1, 1, 0, 0, 0, 0]]]);
    expect(codes(set, [placements[0], { tileId: 'V0', x: 2, y: 0 }])).toEqual(['contact.family-mismatch', 'contact.family-mismatch']);
  });
});

// H at (1,1) lies below the right half of H at (0,0): its slot a is the unit edge centred at (1.5,1), H0's slot f.
describe('validatePlacements, edge mode half-edge contact', () => {
  const placements: Placement[] = [
    { tileId: 'H0', x: 0, y: 0 },
    { tileId: 'H1', x: 1, y: 1 },
  ];

  it('accepts a matching half edge', () => {
    expect(codes(tileset('edge', [['H0', 'H', [0, 0, 0, 0, 0, 1]], ['H1', 'H', [1, 0, 0, 0, 0, 0]]]), placements)).toEqual([]);
  });

  it('reports a mismatched half edge', () => {
    const diagnostics = validatePlacements(tileset('edge', [['H0', 'H', [0, 0, 0, 0, 0, 1]], ['H1', 'H', [0, 0, 0, 0, 0, 0]]]), placements);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['contact.label-mismatch']);
    expect(diagnostics[0]?.message).toContain('pixel (6, 4)');
  });
});
