import { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { placedTiles } from '../core/placement';
import type { Rect } from '../core/rgba-image';
import type { Tileset } from '../core/tileset';
import type { EditorExtension, MapPreviewDisplay } from '../extension-api/editor-extension';
import type { ArtworkSurface } from './artwork';
import { atlasArtworkSurface } from './atlas-artwork-surface';
import { DiagnosticList } from './DiagnosticList';
import { previewSource } from './map-preview-source';
import { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';
import { tileOutlines, tileRole } from './tile-outlines';
import type { ArtworkEditor } from './useArtworkEditor';
import type { useMapGeneration } from './useMapGeneration';
import { readCamera, writeCamera, type Camera, type WorkingSession } from './working-session';
import { ZoomableCanvas } from './ZoomableCanvas';

const maxMapZoom = 128;

interface MapViewProps {
  tileset: Tileset;
  base: Tileset;
  fileName: string;
  editor: ArtworkEditor;
  generation: ReturnType<typeof useMapGeneration>;
  settings: MapSettings;
  previewExtension?: EditorExtension;
  workingSession: WorkingSession;
  showOutlines: boolean;
  onShowOutlines: (show: boolean) => void;
  contextRevision: number;
  controlsTarget?: HTMLElement | null;
  candidateStatus: string;
  onChangeSettings: (settings: MapSettings) => void;
  selectedTileId: string | null;
  highlightedTileIds: ReadonlySet<string>;
  onSelectTile: (tileId: string) => void;
}

export function MapView({ tileset, base, fileName, editor, generation, settings, previewExtension, workingSession,
  showOutlines, onShowOutlines, contextRevision, controlsTarget, candidateStatus, onChangeSettings, selectedTileId, highlightedTileIds, onSelectTile }: MapViewProps) {
  const Preview = previewExtension?.mapPreview;
  const [initialCamera] = useState(() => readCamera(workingSession.read(), 'mapCamera', maxMapZoom));
  const updateCamera = useCallback((camera: Camera | null) => writeCamera(workingSession, 'mapCamera', camera), [workingSession]);
  const [viewportState, setViewportState] = useState<{ region: Rect; zoom: number }>();
  const updateViewport = useCallback((region: Rect, zoom: number) => setViewportState({ region, zoom }), []);
  const brush = useRef<{ x: number; y: number } | undefined>(undefined);
  const updateBrush = useCallback((point: { x: number; y: number }) => { brush.current = point; }, []);
  const readBrushPoint = useCallback(() => brush.current, []);
  const { shortSide } = tileset.config;
  const { width, height } = settings;
  const sizeLimit = mapSizeLimit(shortSide);

  const { result, pending, error } = generation;
  const surface = useMemo(() => {
    if (!result) return null;
    return {
      width,
      height,
      placements: placedTiles(tileset, result.placements).map(({ tile, x, y }) => {
        return { tile, rect: { x: x * shortSide, y: y * shortSide, width: tile.pixels.width, height: tile.pixels.height } };
      }).filter(({ rect }) => rect.x < width && rect.y < height && rect.x + rect.width > 0 && rect.y + rect.height > 0),
    };
  }, [tileset, result, width, height, shortSide]);

  const artwork = editor.artwork;
  const atlas = useMemo(() => atlasArtworkSurface(tileset, base), [tileset, base]);
  const source = useMemo(() => Preview && surface ? previewSource(surface, artwork) : null, [Preview, surface, artwork]);
  const atlasSource = useMemo(() => previewSource(atlas, artwork), [atlas, artwork]);
  const outlines = useMemo(() => {
    const forSurface = (target: ArtworkSurface | null) => tileOutlines(
      (target?.placements ?? []).map(({ tile, rect }) => ({ rect, role: tileRole(tile.id, selectedTileId, highlightedTileIds) })),
      showOutlines,
    );
    return { map: forSurface(surface), atlas: forSurface(atlas) };
  }, [surface, atlas, selectedTileId, highlightedTileIds, showOutlines]);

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

  const viewport = (display?: MapPreviewDisplay) => {
    const atlasLayout = display?.sourceLayout === 'atlas';
    const toolbar = <div className="map-workspace-controls">{display?.toolbar}{!atlasLayout && controls}</div>;
    return <>
      {controlsTarget ? createPortal(toolbar, controlsTarget) : toolbar}
      <ZoomableCanvas
        surface={atlasLayout ? atlas : surface}
        preview={display}
        editor={editor}
        label="Generated map artwork"
        outlines={display?.readOnly ? [] : atlasLayout ? outlines.atlas : outlines.map}
        tileOutlineControl={display?.readOnly ? undefined : { visible: showOutlines, onChange: onShowOutlines }}
        initialCamera={initialCamera}
        maxZoom={maxMapZoom}
        onCameraChange={updateCamera}
        idleReadout={display?.readOnly ? 'External preview' : 'Click a tile to inspect its source'}
        onInspect={({ tile }) => onSelectTile(tile.id)}
        onVisibleRegion={Preview ? updateViewport : undefined}
        onPreviewPoint={Preview ? updateBrush : undefined}
        readOnly={display?.readOnly}
      />
      {!atlasLayout && <div className="map-status" role="status">
        {candidateStatus && <span>{candidateStatus}</span>}
        {pending && <span>Generating map…</span>}
        {error && <span>{error}</span>}
        {result && <>
          <span className="muted">{result.placements.length} placements</span>
          {result.diagnostics.length > 0 ? <DiagnosticList diagnostics={result.diagnostics} /> : <span>Every touching connector matches.</span>}
        </>}
      </div>}
    </>;
  };

  return (
    <div className="map-view">
      {Preview && previewExtension ? <Preview source={source} atlasSource={atlasSource} fileName={fileName} visibleRegion={viewportState?.region ?? null}
        zoom={viewportState?.zoom ?? 1} strokeActive={editor.strokeActive} readBrushPoint={readBrushPoint}
        settings={workingSession.extension(previewExtension.id)}
        contextRevision={contextRevision}>{viewport}</Preview> : viewport()}
    </div>
  );
}
