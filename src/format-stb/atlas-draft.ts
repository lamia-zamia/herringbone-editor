import { SLOT_NAMES, slotLabelCounts, slotLayout } from '../core/connectors';
import type { Diagnostic } from '../core/diagnostic';
import { blitImage, isRgbaImage, rectFitsImage, type RgbaImage } from '../core/rgba-image';
import {
  isBoundedTileList, isTileConstraints, isTileIdCursor, SLOT_INDICES, tileDimensions, validateConfig, type Tile, type Tileset, type TilesetConfig,
} from '../core/tileset';
import { atlasImage, encodeRgbaPng } from './export-atlas';
import { writeHeader } from './header';
import { atlasLayout, atlasSlotId, enumerateSlots, layoutBudgetError, type AtlasLayout, type AtlasSlot } from './layout';

type SlotAddress = Pick<Tile, 'orientation' | 'labels' | 'variantX' | 'variantY'>;

interface AtlasDraftBase extends Tileset {
  readonly nextTileId?: number;
}

export interface AtlasDraft {
  readonly base: AtlasDraftBase;
  readonly config: TilesetConfig;
  readonly tiles: readonly Tile[];
  readonly guides: boolean;
}

export const openDraft = (base: AtlasDraftBase, guides = true): AtlasDraft => ({ base, config: base.config, tiles: base.tiles, guides });
const slotKey = ({ orientation, labels, variantX, variantY }: SlotAddress) => [orientation, ...labels, variantX, variantY].join(',');
export const sameAtlasConfig = (first: TilesetConfig, second: TilesetConfig) =>
  first.mode === second.mode && first.shortSide === second.shortSide
  && first.variantsX === second.variantsX && first.variantsY === second.variantsY
  && first.labelCounts.length === second.labelCounts.length
  && first.labelCounts.every((count, family) => count === second.labelCounts[family]);

export interface AtlasDraftAnalysis {
  readonly layout: AtlasLayout | null;
  readonly slots: readonly AtlasSlot[];
  readonly destinations: ReadonlyMap<string, AtlasSlot>;
  readonly claims: ReadonlyMap<AtlasSlot, readonly Tile[]>;
  readonly missing: readonly AtlasSlot[];
  readonly conflicts: readonly AtlasSlot[];
  readonly tileErrors: ReadonlyMap<string, readonly string[]>;
  readonly diagnostics: readonly Diagnostic[];
  readonly generationTiles: readonly Tile[];
  readonly canRebuild: boolean;
  readonly exportable: boolean;
  readonly canKeepSource: boolean;
}

export function inspectDraft(draft: Pick<AtlasDraft, 'base' | 'config' | 'tiles'>): AtlasDraftAnalysis {
  const { base, config, tiles } = draft ?? {};
  const diagnostics = validateConfig(config);
  const configValid = diagnostics.length === 0;
  const layout = configValid ? atlasLayout(config) : null;
  const budgetError = layout && layoutBudgetError(layout);
  if (budgetError) diagnostics.push({ severity: 'error', code: 'draft.layout-budget', message: budgetError });

  const baseValid = base && validateConfig(base.config).length === 0 && isRgbaImage(base.sourceAtlas)
    && isBoundedTileList(base.tiles);
  if (!baseValid) diagnostics.push({ severity: 'error', code: 'draft.source', message: 'The draft has an invalid source atlas.' });
  const tilesValid = isBoundedTileList(tiles);
  if (!tilesValid) diagnostics.push({ severity: 'error', code: 'draft.tile-count', message: 'The draft has an invalid tile collection.' });

  const slots = diagnostics.length === 0 ? enumerateSlots(config) : [];
  const byAddress = new Map(slots.map((slot) => [slotKey(slot), slot]));
  const destinations = new Map<string, AtlasSlot>();
  const claims = new Map<AtlasSlot, Tile[]>();
  const tileErrors = new Map<string, readonly string[]>();
  const generationTiles: Tile[] = [];
  const sourceTiles = new Map<string, Tile>();
  if (baseValid) {
    for (const tile of base.tiles) {
      if (!isTileConstraints(tile) || sourceTiles.has(tile.id) || !rectFitsImage(tile.atlasBounds, base.sourceAtlas)
        || !isRgbaImage(tile.pixels) || tile.pixels.width !== tile.atlasBounds.width || tile.pixels.height !== tile.atlasBounds.height) {
        diagnostics.push({ severity: 'error', code: 'draft.source-tile', message: 'The source atlas contains an invalid or repeated tile.' });
        continue;
      }
      sourceTiles.set(tile.id, tile);
    }
  }
  const seen = new Set<string>();
  for (const tile of configValid && tilesValid ? tiles : []) {
    if (!isTileConstraints(tile)) {
      diagnostics.push({ severity: 'error', code: 'draft.tile-shape', message: 'A tile has missing or invalid connector data.' });
      continue;
    }
    if (seen.has(tile.id) || !sourceTiles.has(tile.id)) {
      diagnostics.push({ severity: 'error', code: 'draft.tile-id', message: 'The draft contains an unknown or repeated tile ID ' + tile.id + '.' });
      continue;
    }
    seen.add(tile.id);
    const errors: string[] = [];
    const geometry = slotLayout(config.mode, tile.orientation);
    const counts = slotLabelCounts(config, tile.orientation);
    const dimensions = tileDimensions(tile.orientation, config.shortSide);
    if (!isRgbaImage(tile.pixels) || tile.pixels.width !== dimensions.width || tile.pixels.height !== dimensions.height) {
      errors.push('Tile artwork dimensions do not match the target layout.');
    }
    for (const slot of SLOT_INDICES) {
      const label = tile.labels[slot];
      if (label >= counts[slot]) {
        errors.push('Connector ' + SLOT_NAMES[slot] + ' uses label ' + label + ' outside family ' + geometry[slot].family + '.');
      }
    }
    const connectorsFit = errors.length === 0;
    let variantShapeValid = true;
    for (const [axis, variant, count] of [['X', tile.variantX, config.variantsX], ['Y', tile.variantY, config.variantsY]] as const) {
      if (!Number.isSafeInteger(variant) || variant < 0) {
        errors.push('Variant ' + axis + ' must be a nonnegative integer.');
        variantShapeValid = false;
      } else if (variant >= count) {
        errors.push('Variant ' + axis + ' ' + variant + ' lies outside the configured range.');
      }
    }
    if (connectorsFit && variantShapeValid) generationTiles.push(tile);
    if (errors.length > 0) tileErrors.set(tile.id, errors);
    const slot = errors.length === 0 ? byAddress.get(slotKey(tile)) : undefined;
    if (slot) {
      destinations.set(tile.id, slot);
      const assigned = claims.get(slot);
      if (assigned) assigned.push(tile);
      else claims.set(slot, [tile]);
    }
  }

  const missing = slots.filter((slot) => !claims.has(slot));
  const conflicts = slots.filter((slot) => (claims.get(slot)?.length ?? 0) > 1);
  const canRebuild = diagnostics.length === 0 && tileErrors.size === 0 && conflicts.length === 0;
  const exportable = canRebuild && missing.length === 0;
  const canKeepSource = exportable && sameAtlasConfig(base.config, config) && tiles.every((tile) => {
    const slot = destinations.get(tile.id);
    const source = sourceTiles.get(tile.id);
    return source && source.pixels === tile.pixels && slot?.bounds.x === source.atlasBounds.x && slot.bounds.y === source.atlasBounds.y;
  });
  return { layout, slots, destinations, claims, missing, conflicts, tileErrors, diagnostics, generationTiles, canRebuild, exportable, canKeepSource };
}

function drawGuides(atlas: RgbaImage, slot: AtlasSlot, config: TilesetConfig): void {
  const { x, y, width, height } = slot.bounds;
  const setSample = (sampleX: number, sampleY: number, colour: readonly number[]) => {
    atlas.pixels.set(colour, (sampleY * atlas.width + sampleX) * 4);
  };
  const border = [94, 105, 120, 255];
  for (let column = x - 1; column <= x + width; column++) {
    setSample(column, y - 1, border);
    setSample(column, y + height, border);
  }
  for (let row = y; row < y + height; row++) {
    setSample(x - 1, row, border);
    setSample(x + width, row, border);
  }

  const geometry = slotLayout(config.mode, slot.orientation);
  for (const index of SLOT_INDICES) {
    const { family, position } = geometry[index];
    const coordinate = (value: number, origin: number, length: number) =>
      value === 0 ? origin - 1 : origin + Math.min(length, Math.floor(value * config.shortSide));
    const label = slot.labels[index];
    setSample(coordinate(position[0], x, width), coordinate(position[1], y, height), [
      64 + (family * 89 + label * 31) % 192,
      64 + (family * 43 + label * 79) % 192,
      64 + (family * 53 + label * 113) % 192,
      255,
    ]);
  }
}

function renderAtlas(config: TilesetConfig, layout: AtlasLayout, slots: readonly AtlasSlot[], guides: boolean,
  tileForSlot: (slot: AtlasSlot) => { id: string; pixels?: RgbaImage }): Tileset {
  const { minimumWidth: width, minimumHeight: height } = layout;
  const sourceAtlas = { width, height, pixels: new Uint8Array(width * height * 4) };
  const blanks = new Map<string, RgbaImage>();
  const tiles = slots.map((slot) => {
    const { bounds, orientation, labels, variantX, variantY } = slot;
    const { id, pixels: artwork } = tileForSlot(slot);
    let pixels = artwork;
    if (pixels) {
      blitImage(sourceAtlas, pixels, bounds.x, bounds.y);
    } else {
      pixels = blanks.get(orientation) ?? { width: bounds.width, height: bounds.height, pixels: new Uint8Array(bounds.width * bounds.height * 4) };
      blanks.set(orientation, pixels);
    }
    if (guides) drawGuides(sourceAtlas, slot, config);
    return { id, atlasBounds: bounds, orientation, labels, variantX, variantY, pixels };
  });
  writeHeader(sourceAtlas, config);
  return { config, sourceAtlas, tiles };
}

export function createAtlasTemplate(config: TilesetConfig, guides: boolean): Tileset {
  const layout = atlasLayout(config);
  return renderAtlas(config, layout, enumerateSlots(config), guides, (slot) => ({ id: atlasSlotId(slot) }));
}

function renderDraft(draft: AtlasDraft, analysis: AtlasDraftAnalysis, artwork: ReadonlyMap<string, RgbaImage>, fillMissing: boolean): AtlasDraftBase {
  if (!analysis.layout || !analysis.canRebuild || (!fillMissing && !analysis.exportable)) {
    throw new Error('Resolve target slot errors and fill all missing slots before exporting.');
  }
  let nextTileId = draft.base.nextTileId ?? 0;
  if (!isTileIdCursor(nextTileId, draft.base.tiles.map(({ id }) => id))) throw new RangeError('The next tile ID is invalid.');
  if (!Number.isSafeInteger(nextTileId + analysis.missing.length)) throw new RangeError('No tile IDs remain for filling empty slots.');
  const rebuilt = renderAtlas(draft.config, analysis.layout, analysis.slots, draft.guides, (slot) => {
    const tile = analysis.claims.get(slot)?.[0];
    if (tile) {
      const pixels = artwork.get(tile.id) ?? tile.pixels;
      if (!isRgbaImage(pixels) || pixels.width !== slot.bounds.width || pixels.height !== slot.bounds.height) {
        throw new RangeError('Artwork for tile ' + tile.id + ' does not fit the target slot.');
      }
      return { id: tile.id, pixels };
    }
    return { id: 'tile-' + nextTileId++ };
  });
  return { ...rebuilt, nextTileId };
}

export function rebuildAtlas(draft: AtlasDraft, artwork: ReadonlyMap<string, RgbaImage>, fillMissing = false): AtlasDraftBase {
  return renderDraft(draft, inspectDraft(draft), artwork, fillMissing);
}

export function exportDraftPng(draft: AtlasDraft, artwork: ReadonlyMap<string, RgbaImage>): Uint8Array {
  return encodeRgbaPng(draftImage(draft, artwork));
}

export function draftImage(draft: AtlasDraft, artwork: ReadonlyMap<string, RgbaImage>): RgbaImage {
  const analysis = inspectDraft(draft);
  if (analysis.canKeepSource) return atlasImage(draft.base, artwork);
  return renderDraft(draft, analysis, artwork, false).sourceAtlas;
}
