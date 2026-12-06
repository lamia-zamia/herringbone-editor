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
  const result = generateMap(tileset, settings, mulberry32(settings.seed));
  // The generator checks labels while placing tiles on the family-aligned lattice.
  const reply: GenerationResult = result.diagnostics.length === 0 ? result : {
    placements: result.placements,
    diagnostics: [...result.diagnostics, ...validatePlacements(tileset, result.placements)],
  };
  self.postMessage(reply);
};
