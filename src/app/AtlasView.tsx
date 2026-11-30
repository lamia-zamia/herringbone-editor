import { useMemo, useState } from 'react';
import type { DiagnosticLocation } from '../core/diagnostic';
import type { Tileset } from '../core/tileset';
import { HEADER_PIXEL_COUNT } from '../format-stb/header';
import { tileOutlines, tileRole } from './tile-outlines';
import type { ArtworkEditor } from './useArtworkEditor';
import { ZoomableCanvas } from './ZoomableCanvas';

interface AtlasViewProps {
  tileset: Tileset;
  base: Tileset;
  editor: ArtworkEditor;
  selectedTileId: string | null;
  highlightedTileIds: ReadonlySet<string>;
  focusLocation: DiagnosticLocation | null;
  onSelectTile: (tileId: string) => void;
}

export function AtlasView({ tileset, base, editor, selectedTileId, highlightedTileIds, focusLocation, onSelectTile }: AtlasViewProps) {
  const atlas = tileset.sourceAtlas;
  const [showOutlines, setShowOutlines] = useState(true);
  const focusPoint = useMemo(() => {
    if (!focusLocation) return undefined;
    const tile = tileset.tiles.find(({ id }) => id === focusLocation.tileId);
    if (!tile) return undefined;
    const { x, y } = tile.atlasBounds;
    return { x: x + focusLocation.x, y: y + focusLocation.y };
  }, [focusLocation, tileset.tiles]);
  const surface = useMemo(() => {
    const activeIds = new Set(tileset.tiles.map(({ id }) => id));
    return {
      width: atlas.width,
      height: atlas.height,
      background: atlas,
      placements: tileset.tiles.map((tile) => ({ tile, rect: tile.atlasBounds })),
      clearedAreas: base.tiles.filter(({ id }) => !activeIds.has(id)).map(({ atlasBounds }) => atlasBounds),
    };
  }, [atlas, base, tileset]);

  const outlines = useMemo(() => {
    const header = { rect: { x: atlas.width - HEADER_PIXEL_COUNT, y: 0, width: HEADER_PIXEL_COUNT, height: 1 }, colour: '#e0007a', lineWidth: 2 };
    const rects = tileset.tiles.map((tile) => ({ rect: tile.atlasBounds, role: tileRole(tile.id, selectedTileId, highlightedTileIds) }));
    const marks = [header, ...tileOutlines(rects, showOutlines)];
    if (focusPoint) marks.push({ rect: { ...focusPoint, width: 1, height: 1 }, colour: 'var(--accent)', lineWidth: 2 });
    return marks;
  }, [atlas, tileset, selectedTileId, highlightedTileIds, showOutlines, focusPoint]);

  return (
    <ZoomableCanvas
      surface={surface}
      editor={editor}
      label="Tileset atlas artwork"
      outlines={outlines}
      tileOutlineControl={{ visible: showOutlines, onChange: setShowOutlines }}
      idleReadout="Header: magenta mark, top right"
      focusPoint={focusPoint}
      onInspect={({ tile }) => onSelectTile(tile.id)}
    />
  );
}
