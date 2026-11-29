import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { placedTiles } from '../core/placement';
import type { Tileset } from '../core/tileset';
import { DiagnosticList } from './DiagnosticList';
import { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';
import { tileOutlines, tileRole } from './tile-outlines';
import type { ArtworkEditor } from './useArtworkEditor';
import type { useMapGeneration } from './useMapGeneration';
import { ZoomableCanvas } from './ZoomableCanvas';

interface MapViewProps {
  tileset: Tileset;
  editor: ArtworkEditor;
  generation: ReturnType<typeof useMapGeneration>;
  settings: MapSettings;
  controlsTarget?: HTMLElement | null;
  candidateStatus: string;
  onChangeSettings: (settings: MapSettings) => void;
  selectedTileId: string | null;
  highlightedTileIds: ReadonlySet<string>;
  onSelectTile: (tileId: string) => void;
}

export function MapView({ tileset, editor, generation, settings, controlsTarget, candidateStatus, onChangeSettings, selectedTileId, highlightedTileIds, onSelectTile }: MapViewProps) {
  const [showOutlines, setShowOutlines] = useState(true);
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

  const outlines = useMemo(
    () => tileOutlines((surface?.placements ?? []).map(({ tile, rect }) => ({ rect, role: tileRole(tile.id, selectedTileId, highlightedTileIds) })), showOutlines),
    [surface, selectedTileId, highlightedTileIds, showOutlines],
  );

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

  return (
    <div className="map-view">
      {controlsTarget ? createPortal(controls, controlsTarget) : controls}
      <ZoomableCanvas
        surface={surface}
        editor={editor}
        label="Generated map artwork"
        outlines={outlines}
        tileOutlineControl={{ visible: showOutlines, onChange: setShowOutlines }}
        idleReadout="Click a tile to inspect its source"
        onInspect={({ tile }) => onSelectTile(tile.id)}
      />
      <div className="map-status" role="status">
        {candidateStatus && <span>{candidateStatus}</span>}
        {pending && <span>Generating map…</span>}
        {error && <span>{error}</span>}
        {result && <>
          <span className="muted">{result.placements.length} placements</span>
          {result.diagnostics.length > 0 ? <DiagnosticList diagnostics={result.diagnostics} /> : <span>Every touching connector matches.</span>}
        </>}
      </div>
    </div>
  );
}
