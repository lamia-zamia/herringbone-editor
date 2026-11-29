import { expect } from 'vitest';
import { SLOT_NAMES, slotLayout } from '../src/core/connectors';
import type { Orientation, Tileset } from '../src/core/tileset';
import { decodeHeaderBytes } from '../src/format-stb/header';
import { atlasLayout } from '../src/format-stb/layout';

/** Report written by the reference extractor's `inspect(path, include_tiles=True, palette=True)`. */
export interface ExtractorReport {
  readonly file: string;
  readonly image_size: [number, number];
  readonly mode: string;
  readonly colors: number[];
  readonly variants_x: number;
  readonly variants_y: number;
  readonly short_side: number;
  readonly decoded_header: number[];
  readonly minimum_size: [number, number];
  readonly H_columns: number;
  readonly H_rows: number;
  readonly V_columns: number;
  readonly V_rows: number;
  readonly H_count: number;
  readonly V_count: number;
  readonly connections: Record<Orientation, { slot: string; family: number; position_units: number[] }[]>;
  readonly tiles: {
    orientation: Orientation;
    index: number;
    bounds: number[];
    constraints: number[];
    variant_x: number;
    variant_y: number;
  }[];
  readonly payload_palette_rgb: Record<string, number>;
}

function payloadPalette(tileset: Tileset): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { pixels } of tileset.tiles) {
    const samples = new DataView(pixels.pixels.buffer, pixels.pixels.byteOffset, pixels.pixels.byteLength);
    for (let offset = 0; offset < pixels.pixels.length; offset += 4) {
      const key = [0, 1, 2].map((channel) => samples.getUint8(offset + channel).toString(16).padStart(2, '0')).join('').toUpperCase();
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}

export function expectTilesetMatchesReport(tileset: Tileset, report: ExtractorReport): void {
  const { config, sourceAtlas, tiles } = tileset;
  const layout = atlasLayout(config);
  const countOf = (orientation: Orientation) => tiles.filter((tile) => tile.orientation === orientation).length;

  expect({
    image_size: [sourceAtlas.width, sourceAtlas.height],
    mode: config.mode,
    colors: config.labelCounts,
    variants_x: config.variantsX,
    variants_y: config.variantsY,
    short_side: config.shortSide,
    decoded_header: decodeHeaderBytes(sourceAtlas),
    minimum_size: [layout.minimumWidth, layout.minimumHeight],
    H_columns: layout.blocks.H.columns,
    H_rows: layout.blocks.H.rows,
    V_columns: layout.blocks.V.columns,
    V_rows: layout.blocks.V.rows,
    H_count: countOf('H'),
    V_count: countOf('V'),
  }).toEqual({
    image_size: report.image_size,
    mode: report.mode,
    colors: report.colors,
    variants_x: report.variants_x,
    variants_y: report.variants_y,
    short_side: report.short_side,
    decoded_header: report.decoded_header,
    minimum_size: report.minimum_size,
    H_columns: report.H_columns,
    H_rows: report.H_rows,
    V_columns: report.V_columns,
    V_rows: report.V_rows,
    H_count: report.H_count,
    V_count: report.V_count,
  });

  for (const orientation of ['H', 'V'] as const) {
    const connections = slotLayout(config.mode, orientation).map((geometry, slot) => ({
      slot: SLOT_NAMES[slot],
      family: geometry.family,
      position_units: [...geometry.position],
    }));
    expect(connections).toEqual(report.connections[orientation]);
  }

  expect(
    tiles.map((tile) => ({
      id: tile.id,
      bounds: [tile.atlasBounds.x, tile.atlasBounds.y, tile.atlasBounds.width, tile.atlasBounds.height],
      constraints: tile.labels,
      variant_x: tile.variantX,
      variant_y: tile.variantY,
    })),
  ).toEqual(
    report.tiles.map((tile) => ({
      id: `${tile.orientation}${tile.index}`,
      bounds: tile.bounds,
      constraints: tile.constraints,
      variant_x: tile.variant_x,
      variant_y: tile.variant_y,
    })),
  );

  expect(payloadPalette(tileset)).toEqual(report.payload_palette_rgb);
}
