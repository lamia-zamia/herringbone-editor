import { describe, expect, it } from 'vitest';
import { mulberry32 } from './random';

// Expected values from a Python port of the C reference.
const REFERENCE_OUTPUTS: [number, number[]][] = [
  [0, [1144304738, 1416247, 958946056, 627933444, 2007157716]],
  [1, [2693262067, 11749833, 2265367787, 4213581821, 4159151403]],
  [0xffffffff, [3850105811, 813802916, 3073704848, 4054706436, 3630262831]],
];

describe('mulberry32', () => {
  for (const [seed, expected] of REFERENCE_OUTPUTS) {
    it(`matches the reference stream for seed ${seed}`, () => {
      const random = mulberry32(seed);
      expect(expected.map(() => random())).toEqual(expected);
    });
  }
});
