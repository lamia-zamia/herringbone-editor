import { useMemo } from 'react';
import { inspectDraft } from '../format-stb/atlas-draft';
import type { ArtworkDocument } from './artwork-document';
import { previewSource } from './artwork-preview-source';
import type { MapSettings } from './map-settings';
import { placementSurface } from './map-surface';
import { useMapGeneration } from './useMapGeneration';

export { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';

export function useArtworkMapPreview(snapshot: ReturnType<ArtworkDocument['read']> | undefined, settings: MapSettings, active: boolean) {
  const draft = snapshot?.draft;
  const tileset = useMemo(() => draft ? { config: draft.config, tiles: inspectDraft(draft).generationTiles } : null, [draft]);
  const generation = useMapGeneration(tileset, settings, active);
  const surface = useMemo(() => tileset && generation.result
    ? placementSurface(tileset, { ...settings, placements: generation.result.placements }) : null,
  [tileset, generation.result, settings]);
  const artwork = snapshot?.artwork;
  const source = useMemo(() => surface && artwork ? previewSource(surface, artwork) : null, [surface, artwork]);
  return { ...generation, source };
}
