import { Button } from './controls';
import { useMemo, useState } from 'react';
import type { Orientation, Tileset } from '../core/tileset';
import type { Artwork } from './artwork';
import { TileGrid } from './TileGrid';
import { tileRole } from './tile-outlines';

const SECTION_TITLES: Record<Orientation, string> = { H: 'Horizontal', V: 'Vertical' };

interface TileBrowserProps {
  tileset: Tileset;
  artwork: Artwork;
  selectedTileId: string | null;
  highlightedTileIds: ReadonlySet<string>;
  onSelectTile: (tileId: string) => void;
}

export function TileBrowser({ tileset, artwork, selectedTileId, highlightedTileIds, onSelectTile }: TileBrowserProps) {
  const [filter, setFilter] = useState<Orientation | 'all'>('all');
  const tilesByOrientation = useMemo(() => ({
    H: tileset.tiles.filter(({ orientation }) => orientation === 'H'),
    V: tileset.tiles.filter(({ orientation }) => orientation === 'V'),
  }), [tileset.tiles]);
  return (
    <>
      <h2 className="dock-title" title="Raw source pixels identify the same tile in every display mode.">
        Source tiles <span className="muted">{tileset.tiles.length}</span>
      </h2>
      <div className="tile-filters" aria-label="Tile orientation">
        {(['all', 'H', 'V'] as const).map((orientation) => (
          <Button key={orientation} type="button" aria-pressed={filter === orientation}
            aria-label={orientation === 'all' ? 'All tiles' : SECTION_TITLES[orientation] + ' tiles'}
            onClick={() => setFilter(orientation)}>{orientation === 'all' ? 'All' : orientation}</Button>
        ))}
      </div>
      {(['H', 'V'] as const).map((orientation) => {
        if (filter !== 'all' && filter !== orientation) return null;
        const tiles = tilesByOrientation[orientation];
        return (
          <section key={orientation} className="tile-browser-group">
            <h2>
              {SECTION_TITLES[orientation]} ({tiles.length})
            </h2>
            <TileGrid tiles={tiles} artwork={artwork}
              rangeLabel={SECTION_TITLES[orientation] + ' tile range'}
              focusedTileId={selectedTileId ?? undefined}
              roleOf={({ id }) => tileRole(id, selectedTileId, highlightedTileIds)} onSelect={({ id }) => onSelectTile(id)} />
          </section>
        );
      })}
    </>
  );
}
