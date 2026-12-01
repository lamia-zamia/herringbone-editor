import { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { placedTiles } from '../core/placement';
import type { Tileset } from '../core/tileset';
import type { ArtworkPreviewDisplay, ArtworkPreviewPlacementLayout } from '../extension-api/editor-extension';
import { ArtworkPreview } from './ArtworkPreview';
import type { ArtworkSurface } from './artwork';
import { DiagnosticList } from './DiagnosticList';
import { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';
import { tileOutlines, tileRole } from './tile-outlines';
import type { ArtworkEditor } from './useArtworkEditor';
import type { useMapGeneration } from './useMapGeneration';
import { readCamera, writeCamera, type Camera, type WorkingSession } from './working-session';
import { ZoomableCanvas, type ZoomableCanvasProps } from './ZoomableCanvas';

const maxMapZoom = 128;
const placementSurfaces = new WeakMap<ArtworkPreviewPlacementLayout, { tileset: Tileset; surface: ArtworkSurface }>();

function placementSurface(tileset: Tileset, layout: ArtworkPreviewPlacementLayout, atlas?: ArtworkSurface): ArtworkSurface {
  const cached = placementSurfaces.get(layout);
  if (cached?.tileset === tileset) return cached.surface;
  const { width, height, offsetY = 0 } = layout;
  const { shortSide } = tileset.config;
  const surface = {
    width, height,
    placements: (layout.placements === 'atlas' ? atlas?.placements ?? [] : placedTiles(tileset, layout.placements).map(({ tile, x, y }) => ({
      tile, rect: { x: x * shortSide, y: y * shortSide + offsetY, width: tile.pixels.width, height: tile.pixels.height },
    }))).filter(({ rect }) => rect.x < width && rect.y < height && rect.x + rect.width > 0 && rect.y + rect.height > 0),
  };
  placementSurfaces.set(layout, { tileset, surface });
  return surface;
}

interface MapViewProps {
  tileset: Tileset;
  atlas?: ArtworkSurface;
  editor: ArtworkEditor;
  generation: ReturnType<typeof useMapGeneration>;
  settings: MapSettings;
  extensionWorkspace?: { readonly id: string; readonly label: string };
  workingSession: WorkingSession;
  showOutlines: boolean;
  onShowOutlines: (show: boolean) => void;
  controlsTarget?: HTMLElement | null;
  candidateStatus: string;
  onChangeSettings: (settings: MapSettings) => void;
  selectedTileId: string | null;
  highlightedTileIds: ReadonlySet<string>;
  onSelectTile: (tileId: string) => void;
}

export function MapView({ tileset, atlas, editor, generation, settings, extensionWorkspace, workingSession,
  showOutlines, onShowOutlines, controlsTarget, candidateStatus, onChangeSettings, selectedTileId, highlightedTileIds, onSelectTile }: MapViewProps) {
  const cameraKey = extensionWorkspace ? extensionWorkspace.id + ':camera' : 'mapCamera';
  const [initialCamera] = useState(() => readCamera(workingSession.read(), cameraKey, maxMapZoom));
  const updateCamera = useCallback((camera: Camera | null) => writeCamera(workingSession, cameraKey, camera), [workingSession, cameraKey]);
  const { shortSide } = tileset.config;
  const { width, height } = settings;
  const sizeLimit = mapSizeLimit(shortSide);

  const { result, pending, error } = generation;
  const surface = useMemo(() => !extensionWorkspace && result ? placementSurface(tileset, { width, height, placements: result.placements }) : null,
    [extensionWorkspace, tileset, result, width, height]);

  const changeNumber = (key: keyof MapSettings, value: number, minimum: number, maximum: number) => {
    if (Number.isInteger(value)) {
      onChangeSettings({ ...settings, [key]: Math.min(maximum, Math.max(minimum, value)) });
    }
  };

  const controls = (
    <div className="map-controls">
        <label>
          Seed{' '}
          <input type="number" min={0} max={MAX_SEED} value={settings.seed} onChange={(event) => changeNumber('seed', event.target.valueAsNumber, 0, MAX_SEED)} />
        </label>
        <button onClick={() => onChangeSettings({ ...settings, seed: Math.floor(Math.random() * (MAX_SEED + 1)) })}>New seed</button>
        <label>
          Width{' '}
          <input type="number" min={1} max={sizeLimit} value={settings.width} onChange={(event) => changeNumber('width', event.target.valueAsNumber, 1, sizeLimit)} />
        </label>
        <label>
          Height{' '}
          <input type="number" min={1} max={sizeLimit} value={settings.height} onChange={(event) => changeNumber('height', event.target.valueAsNumber, 1, sizeLimit)} />
        </label>
    </div>
  );

  const viewport = (display: ArtworkPreviewDisplay | undefined, viewportInputs: Pick<ZoomableCanvasProps, 'preview' | 'onVisibleRegion' | 'onPreviewPoint'>) => {
    const layout = display?.sourceLayout;
    const shownSurface = extensionWorkspace ? layout ? placementSurface(tileset, layout, atlas) : null : surface;
    const shownOutlines = tileOutlines((shownSurface?.placements ?? []).map(({ tile, rect }) => ({
      rect, role: tileRole(tile.id, selectedTileId, highlightedTileIds),
    })), showOutlines);
    const toolbar = <div className="map-workspace-controls">
      {extensionWorkspace ? display?.generationControls : controls}
    </div>;
    return <>
      {controlsTarget ? createPortal(toolbar, controlsTarget) : toolbar}
      <ZoomableCanvas
        surface={shownSurface}
        {...viewportInputs}
        editor={editor}
        label={extensionWorkspace ? extensionWorkspace.label + ' artwork' : 'Generated map artwork'}
        outlines={display?.readOnly ? [] : shownOutlines}
        tileOutlineControl={display?.readOnly ? undefined : { visible: showOutlines, onChange: onShowOutlines }}
        initialCamera={initialCamera}
        maxZoom={maxMapZoom}
        onCameraChange={updateCamera}
        idleReadout={display?.readOnly ? 'External preview' : 'Click a tile to inspect its source'}
        onInspect={({ tile }) => onSelectTile(tile.id)}
        readOnly={display?.readOnly}
      />
      {!extensionWorkspace && <div className="map-status" role="status">
        {candidateStatus && <span>{candidateStatus}</span>}
        {pending && <span>Generating map…</span>}
        {error && <span>{error}</span>}
        {result && <>
          <span className="muted">{result.placements.length} placements</span>
          {result.diagnostics.length > 0 ? <DiagnosticList diagnostics={result.diagnostics} /> : <span>Every touching connector matches.</span>}
        </>}
      </div>}
      {extensionWorkspace && !shownSurface && <p className="empty" role="status">{display?.status}</p>}
    </>;
  };

  return (
    <div className="map-view">
      <ArtworkPreview surface={extensionWorkspace ? null : surface} editor={editor} seed={extensionWorkspace ? undefined : settings.seed}>{viewport}</ArtworkPreview>
    </div>
  );
}
