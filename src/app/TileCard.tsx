import { Button } from './controls';
import type { RgbaImage } from '../core/rgba-image';
import type { Tile } from '../core/tileset';
import { PixelCanvas } from './PixelCanvas';
import type { OutlineRole } from './tile-outlines';

const THUMBNAIL_LONG_SIDE = 48;

interface TileCardProps {
  tile: Tile;
  image: RgbaImage;
  role: OutlineRole;
  onClick: () => void;
}

export function TileCard({ tile, image, role, onClick }: TileCardProps) {
  return (
    <Button className={`tile-card ${role}`} onClick={onClick} title={tile.id}
      aria-description="Raw source pixels identify the same tile in every display mode.">
      <PixelCanvas image={image} scale={THUMBNAIL_LONG_SIDE / Math.max(image.width, image.height)} />
      <span className="tile-caption">{tile.id}</span>
      <span className="tile-labels">{tile.labels.join(' ')}</span>
    </Button>
  );
}
