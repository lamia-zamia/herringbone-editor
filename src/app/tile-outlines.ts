import type { Rect } from '../core/rgba-image';
import type { Outline } from './ArtworkCanvas';

export type OutlineRole = 'selected' | 'highlighted' | 'plain';

interface RoleRect {
  readonly rect: Rect;
  readonly role: OutlineRole;
}

const OUTLINE_STYLES: Record<OutlineRole, Omit<Outline, 'rect'>> = {
  selected: { colour: '#8fdda6', lineWidth: 2.5 },
  highlighted: { colour: '#ff9500', lineWidth: 2 },
  plain: { colour: 'rgba(137, 163, 150, 0.65)', lineWidth: 1 },
};
const DRAW_ORDER: readonly OutlineRole[] = ['plain', 'highlighted', 'selected'];

/** Draw selection above compatible tiles and the optional neutral outlines. */
export function tileOutlines(rects: readonly RoleRect[], showOutlines: boolean): Outline[] {
  return DRAW_ORDER.filter((role) => showOutlines || role !== 'plain').flatMap((role) =>
    rects.filter((item) => item.role === role).map(({ rect }) => ({ rect, ...OUTLINE_STYLES[role] })),
  );
}

export function tileRole(tileId: string, selectedTileId: string | null, highlightedTileIds: ReadonlySet<string>): OutlineRole {
  return tileId === selectedTileId ? 'selected' : highlightedTileIds.has(tileId) ? 'highlighted' : 'plain';
}
