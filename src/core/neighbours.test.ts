import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import { syntheticTileset } from '../../tests/synthetic-tileset';
import { SLOT_NAMES, slotLabelCounts } from './connectors';
import { neighbourChoices, neighbourPositions, type NeighbourPosition } from './neighbours';
import type { ConnectorMode, Orientation, Tile, Tileset, TilesetConfig } from './tileset';
import { validatePlacements } from './validate-placements';

/** "V 1,-2 bc cf": orientation, offset, then centre slot + neighbour slot for each contact. */
const describePosition = ({ orientation, x, y, contacts }: NeighbourPosition) =>
  [`${orientation} ${x},${y}`, ...contacts.map(({ slot, neighbourSlot }) => SLOT_NAMES[slot] + SLOT_NAMES[neighbourSlot])].join(' ');

// Expected contacts from the slot tables in docs/format.md and STB's traversal.
const EXPECTED: Record<ConnectorMode, Record<Orientation, string[]>> = {
  corner: {
    H: ['V 1,-2 bc cf', 'H -1,-1 ae bf', 'V 2,-1 cb fc', 'V -1,0 ad de', 'V 0,1 da ed', 'H 1,1 ea fb'],
    V: ['V -1,-1 ae bf', 'H 0,-1 ad de', 'H 1,0 da ed', 'H -2,1 bc cf', 'V 1,1 ea fb', 'H -1,2 cb fc'],
  },
  edge: {
    H: ['V 1,-2 bf', 'H -1,-1 af', 'V 2,-1 dd', 'V -1,0 cc', 'V 0,1 ea', 'H 1,1 fa'],
    V: ['V -1,-1 be', 'H 0,-1 ae', 'H 1,0 cc', 'H -2,1 dd', 'V 1,1 eb', 'H -1,2 fb'],
  },
};

const CONFIGS = [
  { mode: 'corner', shortSide: 4, labelCounts: [1, 2, 3, 4], variantsX: 2, variantsY: 1 },
  { mode: 'edge', shortSide: 4, labelCounts: [1, 2, 3, 2, 1, 3], variantsX: 1, variantsY: 2 },
] as const satisfies readonly TilesetConfig[];

describe('neighbourPositions', () => {
  for (const mode of ['corner', 'edge'] as const) {
    for (const orientation of ['H', 'V'] as const) {
      it(`${mode} ${orientation} matches the hand-derived contacts`, () => {
        expect(neighbourPositions(mode, orientation).map(describePosition)).toEqual(EXPECTED[mode][orientation]);
      });
    }
  }
});

const contactsMatch = (centre: Tile, candidate: Tile, position: NeighbourPosition) =>
  position.contacts.every(({ slot, neighbourSlot }) => candidate.labels[neighbourSlot] === centre.labels[slot]);

describe('neighbour candidates on complete tilesets', () => {
  for (const config of CONFIGS) {
    const set = syntheticTileset(config);
    for (const orientation of ['H', 'V'] as const) {
      const centre = set.tiles.filter((tile) => tile.orientation === orientation).at(-1);
      assert(centre);
      it(`${config.mode} ${orientation}: exactly the tiles agreeing at every contact, as many as the free slots allow`, () => {
        for (const { position, candidates } of neighbourChoices(set, centre, neighbourPositions(config.mode, orientation))) {
          const ofOrientation = set.tiles.filter((tile) => tile.orientation === position.orientation);
          const counts = slotLabelCounts(config, position.orientation);
          const contactCombinations = position.contacts
            .map(({ neighbourSlot }) => counts[neighbourSlot])
            .reduce((product, count) => product * count, 1);
          expect(candidates).toEqual(ofOrientation.filter((tile) => contactsMatch(centre, tile, position)));
          expect(candidates).toHaveLength(ofOrientation.length / contactCombinations);
        }
      });
    }
  }
});

describe('suggested neighbours', () => {
  for (const config of CONFIGS) {
    const set = syntheticTileset(config);
    it(`${config.mode}: fills every position of every tile with a surrounding whose contacts all match`, () => {
      for (const centre of set.tiles) {
        const positions = neighbourPositions(config.mode, centre.orientation);
        const neighbours = neighbourChoices(set, centre, positions);
        expect(neighbours.every(({ suggested, position }) => suggested && contactsMatch(centre, suggested, position))).toBe(true);
        const placements = neighbours.flatMap(({ position: { x, y }, suggested }) => suggested ? [{ tileId: suggested.id, x, y }] : []);
        expect(validatePlacements(set, [{ tileId: centre.id, x: 0, y: 0 }, ...placements])).toEqual([]);
      }
    });
  }

  it('leaves a position empty when no tile fits', () => {
    const complete = syntheticTileset(CONFIGS[1]);
    const centre = complete.tiles[0];
    assert(centre);
    const positions = neighbourPositions('edge', centre.orientation);
    const blocked = neighbourChoices(complete, centre, positions).find(({ position }) => position.orientation === 'V');
    assert(blocked);
    const missing = new Set(blocked.candidates);
    const incomplete: Tileset = { ...complete, tiles: complete.tiles.filter((tile) => !missing.has(tile)) };
    const neighbours = neighbourChoices(incomplete, centre, positions);
    expect(neighbours.filter(({ suggested }) => suggested === null).map(({ position }) => position)).toEqual([blocked.position]);
  });
});
