import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import type { TilesetConfig } from '../core/tileset';
import { createAtlasTemplate, exportDraftPng, inspectDraft, openDraft, rebuildAtlas } from './atlas-draft';
import { decodeHeaderBytes } from './header';
import { importAtlasPng } from './read-atlas';

const corner: TilesetConfig = { mode: 'corner', shortSide: 2, labelCounts: [1, 2, 1, 1], variantsX: 1, variantsY: 1 };
const edge: TilesetConfig = { mode: 'edge', shortSide: 2, labelCounts: [1, 2, 1, 1, 1, 1], variantsX: 1, variantsY: 2 };

describe('canonical atlas authoring', () => {
  it('writes native corner and edge headers, dimensions and guides outside the artwork', () => {
    const guided = createAtlasTemplate({ ...corner, variantsX: 2 }, true);
    const unmarked = createAtlasTemplate(edge, false);
    expect([guided.sourceAtlas.width, guided.sourceAtlas.height]).toEqual([28, 42]);
    expect([unmarked.sourceAtlas.width, unmarked.sourceAtlas.height]).toEqual([20, 21]);
    expect(decodeHeaderBytes(guided.sourceAtlas)).toEqual([1, 2, 1, 1, 2, 1, 2, 192, 255]);
    expect(decodeHeaderBytes(unmarked.sourceAtlas)).toEqual([1, 2, 1, 1, 1, 1, 1, 2, 2]);
    const guideAddress = 2 * guided.sourceAtlas.width * 4;
    expect(guided.sourceAtlas.pixels[guideAddress + 3]).toBe(255);
    expect(unmarked.sourceAtlas.pixels.slice(20 * 2 * 4, 20 * 2 * 4 + 4)).toEqual(new Uint8Array(4));
    expect(guided.tiles[0]?.pixels.pixels).toEqual(new Uint8Array(32));
    expect(guided.tiles.find((tile) => tile.id === 'V0')?.atlasBounds).toEqual({ x: 1, y: 15, width: 2, height: 4 });
  });

  it('flags collisions and holes, then exports reassigned artwork in canonical order', () => {
    const base = createAtlasTemplate(corner, false);
    const [first, second, ...remaining] = base.tiles;
    assert(first && second);
    const draft = openDraft(base, false);
    const collision = { ...draft, tiles: [{ ...first, labels: second.labels }, second, ...remaining] };
    const analysis = inspectDraft(collision);
    expect(analysis.conflicts.map(({ index }) => index)).toEqual([1]);
    expect(analysis.missing.map(({ index }) => index)).toEqual([0]);
    expect(analysis.generationTiles).toHaveLength(base.tiles.length);
    expect(() => exportDraftPng(collision, new Map())).toThrow('Resolve target slot errors');

    const resolved = { ...draft, tiles: [{ ...first, labels: second.labels }, { ...second, labels: first.labels }, ...remaining] };
    const firstSamples = [233, 29, 13, 0];
    const secondSamples = [4, 3, 2, 1];
    const paint = (samples: number[]) => ({ ...first.pixels, pixels: Uint8Array.from([...samples, ...new Uint8Array(28)]) });
    const artwork = new Map([[first.id, paint(firstSamples)], [second.id, paint(secondSamples)]]);
    expect(inspectDraft(resolved).canKeepSource).toBe(false);
    const rebuilt = rebuildAtlas(resolved, artwork);
    expect(rebuilt.tiles[0]).toMatchObject({ id: second.id, atlasBounds: first.atlasBounds, pixels: paint(secondSamples) });
    expect(rebuilt.tiles[1]).toMatchObject({ id: first.id, atlasBounds: second.atlasBounds, pixels: paint(firstSamples) });
    const exported = importAtlasPng(exportDraftPng(resolved, artwork));
    expect(exported.diagnostics).toEqual([]);
    assert(exported.tileset);
    const [exportedFirst, exportedSecond] = exported.tileset.tiles;
    assert(exportedFirst && exportedSecond);
    expect(exportedFirst.id).toBe(first.id);
    expect(exportedSecond.id).toBe(second.id);
    expect(Array.from(exportedFirst.pixels.pixels.slice(0, 4))).toEqual(secondSamples);
    expect(Array.from(exportedSecond.pixels.pixels.slice(0, 4))).toEqual(firstSamples);
  });

  it('separates generation candidates from atlas variants and fills holes only on request', () => {
    const base = createAtlasTemplate(corner, false);
    const draft = openDraft(base, false);
    const [first, second, ...rest] = draft.tiles;
    assert(first && second);
    const invalid = { ...draft, tiles: [{ ...first, variantX: 1 }, { ...second, labels: [32, 0, 0, 0, 0, 0] as const }, ...rest] };
    const analysis = inspectDraft(invalid);
    expect([...analysis.tileErrors.keys()]).toEqual(['H0', 'H1']);
    expect(analysis.generationTiles.map((tile) => tile.id)).toContain('H0');
    expect(analysis.generationTiles.map((tile) => tile.id)).not.toContain('H1');
    expect(() => rebuildAtlas(invalid, new Map(), true)).toThrow('Resolve target slot errors');

    const expanded = { ...draft, config: { ...corner, variantsY: 2 } };
    expect(inspectDraft(expanded).missing).toHaveLength(base.tiles.length);
    expect(() => rebuildAtlas(expanded, new Map())).toThrow('fill all missing slots');
    const filled = rebuildAtlas(expanded, new Map(), true);
    expect(filled.tiles).toHaveLength(base.tiles.length * 2);
    expect(inspectDraft(openDraft(filled)).exportable).toBe(true);
  });

  it('checks layout budgets before enumerating slots', () => {
    const oversized: TilesetConfig = { ...edge, labelCounts: [32, 32, 32, 32, 32, 32], variantsX: 64, variantsY: 64 };
    expect(() => createAtlasTemplate(oversized, false)).toThrow('authoring limits');
    const base = createAtlasTemplate(edge, false);
    const analysis = inspectDraft({ ...openDraft(base), config: oversized });
    expect(analysis.diagnostics.map(({ code }) => code)).toEqual(['draft.layout-budget']);
    expect(analysis.slots).toEqual([]);
  });

  it('diagnoses malformed configuration before looking up geometry', () => {
    const base = createAtlasTemplate(edge, false);
    const draft = openDraft(base);
    const invalid: unknown = { ...draft, config: { ...edge, mode: 'unknown' } };
    expect(Reflect.apply(inspectDraft, undefined, [invalid])).toMatchObject({
      layout: null, slots: [], canRebuild: false, exportable: false, diagnostics: [{ code: 'config.mode' }],
    });
  });

  it('reports a malformed variant without coercing it or treating it as a usable draft assignment', () => {
    const draft = openDraft(createAtlasTemplate(edge, false));
    const [first, ...remaining] = draft.tiles;
    assert(first);
    const malformed = { ...draft, tiles: [{ ...first, variantX: { toString: null } }, ...remaining] };
    const result: ReturnType<typeof inspectDraft> = Reflect.apply(inspectDraft, undefined, [malformed]);
    expect(result.tileErrors.get(first.id)).toContain('Variant X must be a nonnegative integer.');
    expect(result.generationTiles.some(({ id }) => id === first.id)).toBe(false);
    expect(result.canRebuild).toBe(false);
  });

  it('rejects duplicate identities and incorrect target image dimensions', () => {
    const base = createAtlasTemplate(edge, false);
    const [first, ...rest] = base.tiles;
    assert(first);
    const draft = openDraft(base);
    expect(inspectDraft({ ...draft, tiles: [first, first, ...rest] })).toMatchObject({
      exportable: false, diagnostics: [{ code: 'draft.tile-id' }],
    });
    const invalidSize = new Map([[first.id, { width: 1, height: 1, pixels: new Uint8Array(4) }]]);
    expect(() => rebuildAtlas(draft, invalidSize)).toThrow('does not fit the target slot');
  });

  it('rejects a stale tile-ID cursor even when it would not immediately reuse an ID', () => {
    const base = createAtlasTemplate(edge, false);
    const [first, ...remaining] = base.tiles;
    assert(first);
    const renamed = { ...base, nextTileId: 1, tiles: [{ ...first, id: 'tile-999' }, ...remaining] };
    const draft = { ...openDraft(renamed), config: { ...edge, variantsX: 2 } };
    expect(() => rebuildAtlas(draft, new Map(), true)).toThrow('next tile ID is invalid');
  });
});
