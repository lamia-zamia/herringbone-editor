import type { TilesetConstraints } from '../core/tileset';
import { validatePlacements } from '../core/validate-placements';
import { generateMap, type GenerationResult, type MapSize } from '../generator/generate-map';
import { mulberry32 } from '../generator/random';

export interface MapGenerationSettings extends MapSize {
  readonly seed: number;
}

export interface MapGenerationRequest {
  readonly tileset: TilesetConstraints;
  readonly settings: MapGenerationSettings;
}

self.onmessage = ({ data: { tileset, settings } }: MessageEvent<MapGenerationRequest>) => {
  const { placements, diagnostics } = generateMap(tileset, settings, mulberry32(settings.seed));
  self.postMessage({
    placements,
    diagnostics: [...diagnostics, ...validatePlacements(tileset, placements)],
  } satisfies GenerationResult);
};
