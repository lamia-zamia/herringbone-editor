import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { Tileset } from '../core/tileset';
import type { ArtworkPreviewDisplay } from '../extension-api/editor-extension';
import { ArtworkPreview } from './ArtworkPreview';
import type { ArtworkSurface } from './artwork';
import { DiagnosticList } from './DiagnosticList';
import { Icon } from './Icon';
import { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';
import { placementSurface } from './map-surface';
import { tileOutlines, tileRole } from './tile-outlines';
import type { ArtworkEditor } from './useArtworkEditor';
import type { useMapGeneration } from './useMapGeneration';
import { Button, IconButton, NumericField } from './controls';
import { Popover } from './Popover';
import { readCamera, writeCamera, type Camera, type WorkingSession } from './working-session';
import { ZoomableCanvas, type ZoomableCanvasProps } from './ZoomableCanvas';

const maxMapZoom = 128;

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
  viewportControls: ReactNode;
  candidateStatus: string;
  onChangeSettings: (settings: MapSettings) => void;
  selectedTileId: string | null;
  highlightedTileIds: ReadonlySet<string>;
  onSelectTile: (tileId: string) => void;
  onOpenSource: (tileId: string) => void;
}

export function MapView({ tileset, atlas, editor, generation, settings, extensionWorkspace, workingSession,
  showOutlines, onShowOutlines, viewportControls, candidateStatus, onChangeSettings, selectedTileId, highlightedTileIds, onSelectTile, onOpenSource }: MapViewProps) {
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
        <NumericField label="Seed" min={0} max={MAX_SEED} value={settings.seed} onChange={(event) => changeNumber('seed', event.target.valueAsNumber, 0, MAX_SEED)} />
        <Button onClick={() => onChangeSettings({ ...settings, seed: Math.floor(Math.random() * (MAX_SEED + 1)) })}>New seed</Button>
        <NumericField label="Width" min={1} max={sizeLimit} value={settings.width} onChange={(event) => changeNumber('width', event.target.valueAsNumber, 1, sizeLimit)} />
        <NumericField label="Height" min={1} max={sizeLimit} value={settings.height} onChange={(event) => changeNumber('height', event.target.valueAsNumber, 1, sizeLimit)} />
    </div>
  );

  const viewport = (display: ArtworkPreviewDisplay | undefined, viewportInputs: Pick<ZoomableCanvasProps, 'preview' | 'onVisibleRegion' | 'onPreviewPoint'>) => {
    const layout = display?.sourceLayout;
    const shownSurface = extensionWorkspace ? layout ? placementSurface(tileset, layout, atlas) : null : surface;
    const shownOutlines = tileOutlines((shownSurface?.placements ?? []).map(({ tile, rect }) => ({
      rect, role: tileRole(tile.id, selectedTileId, highlightedTileIds),
    })), showOutlines);
    const generationControls = extensionWorkspace ? display?.generationControls : controls;
    return <>
      <ZoomableCanvas
        surface={shownSurface}
        {...viewportInputs}
        controls={<>
          {viewportControls}
          {generationControls && <Popover trigger="Map settings" className="map-settings-panel">{generationControls}</Popover>}
          {!display?.readOnly && <IconButton className="viewport-icon-button" label="Open in Atlas"
            title={selectedTileId ? 'Open ' + selectedTileId + ' in Atlas' : 'Open source tile in Atlas'} disabled={!selectedTileId || !shownSurface}
            onClick={() => { if (selectedTileId) onOpenSource(selectedTileId); }}><Icon name="blocks" /></IconButton>}
        </>}
        editor={editor}
        label={extensionWorkspace ? extensionWorkspace.label + ' artwork' : 'Generated map artwork'}
        outlines={display?.readOnly ? [] : shownOutlines}
        tileOutlineControl={display?.readOnly ? undefined : { visible: showOutlines, onChange: onShowOutlines }}
        initialCamera={initialCamera}
        maxZoom={maxMapZoom}
        onCameraChange={updateCamera}
        idleReadout={display?.readOnly ? 'External preview' : ''}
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
