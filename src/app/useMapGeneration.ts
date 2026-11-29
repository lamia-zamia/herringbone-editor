import { useEffect, useMemo, useState } from 'react';
import type { TilesetConstraints } from '../core/tileset';
import type { GenerationResult } from '../generator/generate-map';
import type { MapGenerationRequest, MapGenerationSettings } from './map-generation.worker';

interface MapGenerationResponse {
  readonly request: MapGenerationRequest;
  readonly result: GenerationResult | null;
  readonly error: string | null;
}

export function useMapGeneration(tileset: TilesetConstraints | null, settings: MapGenerationSettings | undefined, activeView: boolean) {
  const constraints = useMemo(() => tileset && ({
    config: tileset.config,
    tiles: tileset.tiles.map(({ id, orientation, labels }) => ({ id, orientation, labels })),
  }), [tileset]);
  const request = useMemo(() => constraints && settings && ({ tileset: constraints, settings }), [constraints, settings]);
  const [response, setResponse] = useState<MapGenerationResponse | null>(null);

  useEffect(() => {
    if (!activeView || !request || response?.request === request) {
      return;
    }
    let active = true;
    let worker: Worker | undefined;
    const fail = (error: string) => {
      if (active) {
        setResponse({ request, result: null, error });
        worker?.terminate();
      }
    };
    try {
      worker = new Worker(new URL('./map-generation.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<GenerationResult>) => {
        if (active) {
          setResponse({ request, result: data, error: null });
          worker?.terminate();
        }
      };
      worker.onerror = (event) => fail(event.message || 'The map generation worker could not start.');
      worker.onmessageerror = () => fail('The map generation result could not be read.');
      worker.postMessage(request);
    } catch (error) {
      queueMicrotask(() => fail(error instanceof Error ? error.message : String(error)));
    }
    return () => {
      active = false;
      worker?.terminate();
    };
  }, [activeView, request, response]);

  const current = response?.request === request ? response : null;
  return {
    result: current?.result ?? null,
    pending: activeView && Boolean(request) && current === null,
    error: current?.error ?? null,
  };
}
