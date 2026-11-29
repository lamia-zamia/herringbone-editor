import { useMemo, useState } from 'react';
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
  onSelectTile: (tileId: string) => void;
}

export function AtlasView({ tileset, base, editor, selectedTileId, highlightedTileIds, onSelectTile }: AtlasViewProps) {
  const atlas = tileset.sourceAtlas;
  const [showOutlines, setShowOutlines] = useState(true);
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
    return [header, ...tileOutlines(rects, showOutlines)];
  }, [atlas, tileset, selectedTileId, highlightedTileIds, showOutlines]);

  return (
    <ZoomableCanvas
      surface={surface}
      editor={editor}
      label="Tileset atlas artwork"
      outlines={outlines}
      tileOutlineControl={{ visible: showOutlines, onChange: setShowOutlines }}
      idleReadout="Header: magenta mark, top right"
      onInspect={({ tile }) => onSelectTile(tile.id)}
    />
  );
}
