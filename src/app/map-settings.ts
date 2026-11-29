export interface MapSettings {
  readonly seed: number;
  /** Pixels. */
  readonly width: number;
  readonly height: number;
}

const MAX_SHORT_SIDES = 200;
const MAX_PIXELS = 4096;
export const MAX_SEED = 0xffffffff;

export const mapSizeLimit = (shortSide: number) => Math.min(MAX_PIXELS, MAX_SHORT_SIDES * shortSide);

export function defaultMapSettings(shortSide: number): MapSettings {
  const limit = mapSizeLimit(shortSide);
  return { seed: 1, width: Math.min(limit, 24 * shortSide), height: Math.min(limit, 16 * shortSide) };
}
