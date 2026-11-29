import { useMemo, useState } from 'react';
import type { Tile } from '../core/tileset';
import { tileArtwork, type Artwork } from './artwork';
import { TileCard } from './TileCard';
import type { OutlineRole } from './tile-outlines';

const PAGE_SIZE = 96;

interface TileGridProps {
  tiles: readonly Tile[];
  artwork: Artwork;
  rangeLabel: string;
  focusedTileId?: string;
  roleOf: (tile: Tile) => OutlineRole;
  onSelect: (tile: Tile) => void;
}

export function TileGrid({ tiles, artwork, rangeLabel, focusedTileId, roleOf, onSelect }: TileGridProps) {
  const focusedPage = useMemo(() => {
    if (focusedTileId === undefined) return null;
    const index = tiles.findIndex(({ id }) => id === focusedTileId);
    return index < 0 ? null : Math.floor(index / PAGE_SIZE);
  }, [focusedTileId, tiles]);
  const [chosenRange, setChosenRange] = useState(() => ({ page: focusedPage ?? 0, focusedTileId, focusedPage }));
  const pageCount = Math.ceil(tiles.length / PAGE_SIZE);
  if (chosenRange.focusedTileId !== focusedTileId || chosenRange.focusedPage !== focusedPage) {
    setChosenRange({ focusedTileId, focusedPage, page: focusedPage ?? chosenRange.page });
  }
  const page = Math.max(0, Math.min(chosenRange.page, pageCount - 1));
  const first = page * PAGE_SIZE;

  return (
    <>
      {pageCount > 1 && (
        <label className="tile-range">
          Tiles{' '}
          <select aria-label={rangeLabel} value={page} onChange={(event) => setChosenRange({ page: Number(event.target.value), focusedTileId, focusedPage })}>
            {Array.from({ length: pageCount }, (_, index) => (
              <option key={index} value={index}>{index * PAGE_SIZE + 1}–{Math.min((index + 1) * PAGE_SIZE, tiles.length)}</option>
            ))}
          </select>
        </label>
      )}
      <div className="tile-grid">
        {tiles.slice(first, first + PAGE_SIZE).map((tile) => (
          <TileCard key={tile.id} tile={tile} image={tileArtwork(artwork, tile)}
            role={roleOf(tile)} onClick={() => onSelect(tile)} />
        ))}
      </div>
    </>
  );
}
