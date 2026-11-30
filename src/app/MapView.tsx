import { useMemo, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { placedTiles } from '../core/placement';
import { blitImage, type Rect, type RgbaImage } from '../core/rgba-image';
import type { Tileset } from '../core/tileset';
import type { MapPreviewDisplay, MapPreviewProps, MapPreviewSource } from '../extension-api/editor-extension';
import { tileArtwork, type Artwork } from './artwork';
import type { ArtworkSurface } from './ArtworkCanvas';
import { atlasArtworkSurface } from './atlas-artwork-surface';
import { DiagnosticList } from './DiagnosticList';
import { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';
import { tileOutlines, tileRole } from './tile-outlines';
import type { ArtworkEditor } from './useArtworkEditor';
import type { useMapGeneration } from './useMapGeneration';
import { ZoomableCanvas } from './ZoomableCanvas';

interface MapViewProps {
  tileset: Tileset;
  base: Tileset;
  fileName: string;
  editor: ArtworkEditor;
  generation: ReturnType<typeof useMapGeneration>;
  settings: MapSettings;
  preview?: ComponentType<MapPreviewProps>;
  contextRevision: number;
  controlsTarget?: HTMLElement | null;
  candidateStatus: string;
  onChangeSettings: (settings: MapSettings) => void;
  selectedTileId: string | null;
  highlightedTileIds: ReadonlySet<string>;
  onSelectTile: (tileId: string) => void;
}

export function MapView({ tileset, base, fileName, editor, generation, settings, preview: Preview, contextRevision, controlsTarget, candidateStatus, onChangeSettings, selectedTileId, highlightedTileIds, onSelectTile }: MapViewProps) {
  const [showOutlines, setShowOutlines] = useState(true);
  const [visibleRegion, setVisibleRegion] = useState<Rect | null>(null);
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
        tileOutlineControl={display?.readOnly ? undefined : { visible: showOutlines, onChange: setShowOutlines }}
        idleReadout={display?.readOnly ? 'External preview' : 'Click a tile to inspect its source'}
        onInspect={({ tile }) => onSelectTile(tile.id)}
        onVisibleRegion={Preview ? setVisibleRegion : undefined}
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
      {Preview ? <Preview source={source} atlasSource={atlasSource} fileName={fileName} visibleRegion={visibleRegion}
        contextRevision={contextRevision}>{viewport}</Preview> : viewport()}
    </div>
  );
}

function previewSource(surface: ArtworkSurface, artwork: Artwork): MapPreviewSource {
  const { width, height, background, clearedAreas, placements } = surface;
  let image: RgbaImage | undefined;
  return {
    width, height,
    readPixels() {
      if (image) return image;
      const pixels = background?.pixels.slice() ?? new Uint8Array(width * height * 4);
      for (const rect of clearedAreas ?? []) {
        for (let y = rect.y; y < rect.y + rect.height; y++) {
          pixels.fill(0, (y * width + rect.x) * 4, (y * width + rect.x + rect.width) * 4);
        }
      }
      image = { width, height, pixels };
      for (const { tile, rect } of placements) blitImage(image, tileArtwork(artwork, tile), rect.x, rect.y);
      return image;
    },
  };
}
