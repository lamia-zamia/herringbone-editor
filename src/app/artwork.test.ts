import { describe, expect, test, vi } from 'vitest';
import type { Tile } from '../core/tileset';
import { defineExtension } from '../extension-api/editor-extension';
import { createAtlasTemplate, openDraft, type AtlasDraft } from '../format-stb/atlas-draft';
import { fillPixels, mapStrokePixels, tileArtwork, type PixelPoint } from './artwork';
import { createDocumentStore, documentReducer, initialDocument, isDirty, type DocumentSession } from './document-state';

const clear = [31, 47, 59, 0];
const otherClear = [31, 47, 60, 0];
const paint = [122, 183, 239, 128];
const colour = 0x7ab7ef80;
const point = { x: 0, y: 0 };
const base = createAtlasTemplate({ mode: 'corner', labelCounts: [1, 2, 1, 1], shortSide: 2, variantsX: 1, variantsY: 1 }, true);
const [first, second] = base.tiles;
if (!first || !second) throw new Error('The fixture needs two tiles.');

function sessionFor(draft: AtlasDraft = openDraft(base)): DocumentSession {
  return {
    id: 'fixture', fileName: 'fixture.png', unknownExtensionData: {}, untouchedRecovery: false,
    savedRevision: 0, nextTileId: 0,
    current: { draft, artwork: new Map(), extensionState: new Map(), mapSettings: { seed: 1, width: 12, height: 12 }, revision: 0 },
  };
}

function stateFor(tile: Tile) {
  const draft = openDraft({ ...base, tiles: base.tiles.map((source) => source.id === tile.id ? tile : source) });
  return documentReducer(initialDocument, { type: 'open', session: sessionFor(draft) });
}

const transparentTile = {
  ...first,
  pixels: { ...first.pixels, pixels: Uint8Array.from(Array.from({ length: 8 }, () => clear).flat()) },
};
const pencil = (tile: Tile, rgba = colour) => ({
  type: 'stroke-start', paint: true, operation: { apply: () => rgba }, targets: new Map([[tile, [point]]]),
} as const);
const drag = (tile: Tile, across?: Tile) => {
  const targets = new Map<Tile, readonly PixelPoint[]>([[tile, [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }]]]);
  if (across) targets.set(across, [point]);
  return { type: 'stroke-drag', targets } as const;
};

describe('artwork commands', () => {
  test('paints multiple source tiles in one reversible stroke without modifying the source', () => {
    const original = stateFor(transparentTile);
    const live = documentReducer(documentReducer(original, pencil(transparentTile)), drag(transparentTile, second));
    expect(live.session && Array.from(tileArtwork(live.session.current.artwork, transparentTile).pixels))
      .toEqual([paint, paint, paint, paint, clear, clear, clear, clear].flat());
    expect(live.session && Array.from(tileArtwork(live.session.current.artwork, second).pixels.slice(0, 4))).toEqual(paint);
    expect(Array.from(transparentTile.pixels.pixels)).toEqual(Array.from({ length: 8 }, () => clear).flat());

    const undone = documentReducer(documentReducer(live, { type: 'finish' }), { type: 'undo' });
    expect(undone.session?.current).toBe(original.session?.current);
    const redone = documentReducer(undone, { type: 'redo' });
    expect(redone.session?.current).toBe(live.session?.current);
  });

  test('fills four-connected exact RGBA matches and clips to the selection', () => {
    const image = { width: 4, height: 3, pixels: Uint8Array.from([
      clear, clear, otherClear, clear,
      clear, otherClear, clear, clear,
      clear, clear, clear, clear,
    ].flat()) };
    const edited = fillPixels(image, point, colour, { x: 0, y: 0, width: 4, height: 2 });
    expect(Array.from(edited.pixels)).toEqual([
      paint, paint, otherClear, clear,
      paint, otherClear, clear, clear,
      clear, clear, clear, clear,
    ].flat());
  });

  test('transforms each source sample once across placements and checkpoints', () => {
    const original = stateFor(transparentTile);
    const apply = vi.fn((rgba: number) => rgba === 0x1f2f3b00 ? rgba + 0x01010100 : colour);
    const started = documentReducer(original, {
      type: 'stroke-start', operation: { apply }, targets: new Map([[transparentTile, [point]]]),
    });
    const checkpoint = documentReducer(started, { type: 'checkpoint' });
    const dragged = documentReducer(checkpoint, {
      type: 'stroke-drag',
      targets: new Map([[{ ...transparentTile }, [point, { x: 1, y: 0 }]], [second, [point]]]),
    });
    expect(apply).toHaveBeenCalledTimes(3);
    expect(dragged.session && Array.from(tileArtwork(dragged.session.current.artwork, transparentTile).pixels.slice(0, 12)))
      .toEqual([[32, 48, 60, 0], [32, 48, 60, 0], clear].flat());
    expect(dragged.session && Array.from(tileArtwork(dragged.session.current.artwork, second).pixels.slice(0, 4))).toEqual(paint);
    const undone = documentReducer(documentReducer(dragged, { type: 'finish' }), { type: 'undo' });
    expect(undone.session?.current).toBe(original.session?.current);
    expect(undone.undo).toHaveLength(0);
  });

  test('repeats the current pixel and preserves drag deduplication', () => {
    const original = stateFor(transparentTile);
    const targets = new Map([[transparentTile, [point]]]);
    const apply = (rgba: number) => rgba + 0x01010100;
    const started = documentReducer(original, {
      type: 'stroke-start', operation: { apply }, targets,
    });
    const repeated = documentReducer(started, { type: 'stroke-repeat', targets });
    const dragged = documentReducer(repeated, { type: 'stroke-drag', targets });
    expect(dragged).toBe(repeated);
    expect(repeated.session && Array.from(tileArtwork(repeated.session.current.artwork, transparentTile).pixels.slice(0, 12)))
      .toEqual([[33, 49, 61, 0], clear, clear].flat());
    const finished = documentReducer(repeated, { type: 'finish' });
    expect(documentReducer(finished, { type: 'stroke-repeat', targets })).toBe(finished);
    expect(documentReducer(finished, { type: 'undo' }).session?.current).toBe(original.session?.current);
  });

  test('repeats the original region within a marquee after its source samples change', () => {
    const seed = [10, 10, 10, 191];
    const neighbor = [10, 10, 10, 63];
    const other = [11, 11, 11, 255];
    const tile = {
      ...transparentTile,
      pixels: { ...transparentTile.pixels, pixels: Uint8Array.from([
        seed, neighbor, other, seed,
        seed, clear, clear, clear,
      ].flat()) },
    };
    const original = documentReducer(stateFor(tile), {
      type: 'select', selection: { tileId: tile.id, rect: { x: 0, y: 0, width: 3, height: 1 } },
    });
    const targets = new Map([[tile, [point]]]);
    const started = documentReducer(original, {
      type: 'stroke-start', targets, operation: {
        apply: (rgba) => rgba + 0x01010100,
        connectedRegion: (rgba, seed) => rgba >>> 8 === seed >>> 8,
      },
    });
    const dragged = documentReducer(started, { type: 'stroke-drag', targets: new Map([[tile, [{ x: 2, y: 0 }]]]) });
    expect(dragged).toBe(started);
    const repeated = documentReducer(dragged, { type: 'stroke-repeat', targets });
    expect(repeated.session && Array.from(tileArtwork(repeated.session.current.artwork, tile).pixels))
      .toEqual([[12, 12, 12, 191], [12, 12, 12, 63], other, seed, seed, clear, clear, clear].flat());
    const undone = documentReducer(documentReducer(repeated, { type: 'finish' }), { type: 'undo' });
    expect(undone.session?.current).toBe(original.session?.current);
    expect(documentReducer(undone, { type: 'redo' }).session?.current).toBe(repeated.session?.current);
  });

  test('transforms mixed connected samples even when the starting sample stays unchanged', () => {
    const unchanged = [20, 20, 20, 127];
    const editable = [10, 10, 10, 63];
    const wall = [0, 0, 0, 255];
    const image = { width: 3, height: 2, pixels: Uint8Array.from([
      unchanged, editable, wall,
      wall, wall, editable,
    ].flat()) };
    const edited = mapStrokePixels(image, [point], null, {
      apply: (rgba) => rgba >>> 24 === 10 ? rgba + 0x0a0a0a00 : rgba,
      connectedRegion: (rgba) => rgba >>> 24 > 0,
    });
    expect(Array.from(edited.image.pixels)).toEqual([unchanged, [20, 20, 20, 63], wall, wall, wall, editable].flat());
  });

  test('applies an exact stroke and a marquee transform as separate undoable changes', () => {
    const tile = {
      ...transparentTile,
      pixels: { ...transparentTile.pixels, pixels: Uint8Array.from([
        ...clear, ...otherClear, ...clear, ...clear, ...clear, ...clear, ...clear, ...clear,
      ]) },
    };
    const original = stateFor(tile);
    const painted = documentReducer(documentReducer(documentReducer(original, pencil(tile)), drag(tile)), { type: 'finish' });
    const selection = documentReducer(painted, { type: 'select', selection: { tileId: tile.id, rect: { x: 1, y: 0, width: 2, height: 1 } } });
    const changed = documentReducer(selection, { type: 'transform-selection', transform: (rgba) => rgba === colour ? 0xabcdef00 : rgba });
    expect(changed.session && Array.from(tileArtwork(changed.session.current.artwork, tile).pixels.slice(0, 16)))
      .toEqual([...paint, 171, 205, 239, 0, 171, 205, 239, 0, ...paint]);
    const undone = documentReducer(changed, { type: 'undo' });
    expect(undone.session?.current).toBe(painted.session?.current);
    expect(documentReducer(undone, { type: 'undo' }).session?.current).toBe(original.session?.current);
  });

  test('keeps redo through a no-op and clears it when a new edit lands', () => {
    const fill = { type: 'fill', tile: transparentTile, point, colour } as const;
    const painted = documentReducer(stateFor(transparentTile), fill);
    const undone = documentReducer(painted, { type: 'undo' });
    const unchanged = documentReducer(undone, { ...fill, colour: 0x1f2f3b00 });
    expect(documentReducer(unchanged, { type: 'redo' }).session?.current).toBe(painted.session?.current);
    const changed = documentReducer(unchanged, { ...fill, colour: 0xaabbcc00 });
    expect(documentReducer(changed, { type: 'redo' })).toBe(changed);
    const pixels = changed.session && tileArtwork(changed.session.current.artwork, transparentTile).pixels;
    expect(Array.from(pixels ?? [])).toEqual(Array.from({ length: 8 }, () => [170, 187, 204, 0]).flat());
  });

  test('checkpoints a live stroke, then continues painting back to the same save point on undo', () => {
    const original = stateFor(transparentTile);
    const started = documentReducer(original, pencil(transparentTile));
    const checkpoint = documentReducer(started, { type: 'checkpoint' });
    if (!checkpoint.session) throw new Error('The fixture must be open.');
    const { current } = checkpoint.session;
    const dragged = documentReducer(checkpoint, drag(transparentTile));
    const saved = documentReducer(dragged, { type: 'saved', id: checkpoint.session.id, revision: current.revision });
    expect(saved.session && isDirty(saved.session)).toBe(true);
    const undone = documentReducer(saved, { type: 'undo' });
    expect(undone.session?.current).toBe(current);
    expect(undone.session && isDirty(undone.session)).toBe(false);
    expect(documentReducer(undone, { type: 'redo' }).session?.current).toBe(dragged.session?.current);
  });
});

describe('document history', () => {
  test('a branch never reuses the saved revision identity', () => {
    const store = createDocumentStore();
    const opened = sessionFor();
    store.dispatch({ type: 'open', session: opened });
    const edited = store.dispatch({ type: 'config', config: { ...base.config, variantsX: 2 } }).session;
    if (!edited) throw new Error('The fixture must be open.');
    store.dispatch({ type: 'saved', id: edited.id, revision: edited.current.revision });
    expect(store.dispatch({ type: 'undo' }).session?.current.draft.config).toEqual(opened.current.draft.config);
    const redone = store.dispatch({ type: 'redo' }).session;
    expect(redone && isDirty(redone)).toBe(false);
    store.dispatch({ type: 'undo' });
    const branch = store.dispatch({ type: 'guides', guides: false }).session;
    expect(branch?.current.revision).not.toBe(edited.current.revision);
    expect(branch && isDirty(branch)).toBe(true);
    expect(store.dispatch({ type: 'redo' }).session).toBe(branch);
    const replaced = { ...opened, id: 'replacement' };
    store.dispatch({ type: 'open', session: replaced });
    expect(store.dispatch({ type: 'saved', id: edited.id, revision: edited.current.revision }).session).toBe(replaced);
  });

  test('undoes and redoes connector, paint, settings, extension, and rebuild commands in order', () => {
    const store = createDocumentStore();
    const extension = defineExtension<string>({
      id: 'note', projectState: { version: 1, initial: '', read: String, write: (state) => state, estimateBytes: (state) => 2 * state.length },
      tools: [{ id: 'note', label: 'Note', click: ({ tile }) => tile.id }],
    });
    const initial = extension.initialize();
    const marked = initial.tools.get('note')?.({ tile: first, ...point });
    if (!marked) throw new Error('The fixture must change the note.');
    const opened = sessionFor();
    const versions = [
      store.dispatch({ type: 'open', session: opened }).session?.current,
      store.dispatch({ type: 'extension-state', extensionId: 'note', state: marked }).session?.current,
      store.dispatch(pencil(first, 0xaabbcc00)).session?.current,
      store.dispatch({ type: 'update-tile', tile: { ...first, labels: second.labels } }).session?.current,
    ];
    expect(store.dispatch({ type: 'undo' }).session?.current).toBe(versions[2]);
    const expanded = { ...base.config, variantsX: 2 };
    const changedConfig = store.dispatch({ type: 'config', config: expanded }).session?.current;
    const confirmHistoryReset = vi.fn(() => false);
    const rebuilt = store.dispatch({ type: 'rebuild' }, confirmHistoryReset).session?.current;
    expect(confirmHistoryReset).not.toHaveBeenCalled();
    expect(rebuilt?.artwork.size).toBe(0);
    expect(rebuilt?.extensionState.get('note')).toBe(marked);
    expect(rebuilt?.draft.tiles.find(({ id }) => id === first.id)?.pixels.pixels.slice(0, 4)).toEqual(Uint8Array.of(170, 187, 204, 0));
    const timeline = [...versions.slice(0, 3), changedConfig, rebuilt];
    for (const version of timeline.slice(0, -1).reverse()) {
      expect(store.dispatch({ type: 'undo' }).session?.current).toBe(version);
    }
    for (const version of timeline.slice(1)) {
      expect(store.dispatch({ type: 'redo' }).session?.current).toBe(version);
    }
  });

  test('rebuilding after undo never reassigns IDs from an abandoned branch', () => {
    const store = createDocumentStore();
    store.dispatch({ type: 'open', session: sessionFor() });
    store.dispatch({ type: 'config', config: { ...base.config, variantsX: 2 } });
    const firstBuild = store.dispatch({ type: 'rebuild' }).session;
    store.dispatch({ type: 'undo' });
    const secondBuild = store.dispatch({ type: 'rebuild' }).session;
    if (!firstBuild || !secondBuild) throw new Error('The fixture must be open.');
    const oldIds = new Set(firstBuild.current.draft.tiles.map(({ id }) => id));
    const originalIds = new Set(base.tiles.map(({ id }) => id));
    const newIds = secondBuild.current.draft.tiles.map(({ id }) => id);
    expect(newIds).toEqual(expect.arrayContaining([...originalIds]));
    expect(newIds.filter((id) => !originalIds.has(id)).every((id) => !oldIds.has(id))).toBe(true);
    expect(new Set(newIds).size).toBe(newIds.length);
  });

  test('requires confirmation before an oversized rebuild clears undo and redo', () => {
    const store = createDocumentStore(2_000);
    store.dispatch({ type: 'open', session: sessionFor() });
    store.dispatch({ type: 'guides', guides: false });
    store.dispatch({ type: 'config', config: { ...base.config, variantsX: 2 } });
    const before = store.dispatch({ type: 'undo' });
    expect(before.undo).toHaveLength(1);
    expect(before.redo).toHaveLength(1);
    const changed = vi.fn();
    store.subscribe(changed);

    expect(store.dispatch({ type: 'rebuild' })).toBe(before);
    const decline = vi.fn(() => false);
    expect(store.dispatch({ type: 'rebuild' }, decline)).toBe(before);
    expect(decline).toHaveBeenCalledOnce();
    expect(changed).not.toHaveBeenCalled();

    const accept = vi.fn(() => true);
    const after = store.dispatch({ type: 'rebuild' }, accept);
    expect(accept).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledOnce();
    expect(after.session?.current.draft.base).not.toBe(before.session?.current.draft.base);
    expect(after.undo).toHaveLength(0);
    expect(after.redo).toHaveLength(0);
  });

  test('trims the oldest undoable states by retained image size and never jumps across a gap', () => {
    const layout = { ...base.config, shortSide: 96 };
    const largeBase = createAtlasTemplate(layout, true);
    const tile = largeBase.tiles[0];
    if (!tile) throw new Error('The fixture needs a tile.');
    const historyBudget = 220_000;
    let state = documentReducer(initialDocument, { type: 'open', session: sessionFor(openDraft(largeBase)) }, historyBudget);
    const changes = [0x11887700, 0x22887700, 0x33887700, 0x44887700];
    for (const colour of changes) state = documentReducer(state, { type: 'fill', tile, point, colour }, historyBudget);
    expect(state.historyBytes).toBeLessThanOrEqual(historyBudget);
    const last = state.session?.current;
    const undone = documentReducer(state, { type: 'undo' }, historyBudget);
    expect(undone.undo).toHaveLength(0);
    expect(undone.session?.current.artwork.get(tile.id)?.pixels[0]).toBe(0x33);
    expect(documentReducer(undone, { type: 'undo' }, historyBudget)).toBe(undone);
    expect(documentReducer(undone, { type: 'redo' }, historyBudget).session?.current).toBe(last);
    const oversized = documentReducer(state, { type: 'rebuild' }, historyBudget);
    expect(oversized.undo).toHaveLength(0);
  });

  test('charges retained extension buffers against the shared history budget without calling project writers', () => {
    const write = vi.fn(() => { throw new Error('Project writer failed.'); });
    const estimateBytes = vi.fn((mask: Uint8Array) => mask.byteLength);
    const extension = defineExtension<Uint8Array>({
      id: 'mask',
      projectState: { version: 1, initial: new Uint8Array(32), read: () => new Uint8Array(), write, estimateBytes },
      tools: [{ id: 'mask', label: 'Mask', click: ({ x }) => new Uint8Array(x === 3 ? 5000 : 1200).fill(x) }],
    });
    const initialMask = extension.initialize();
    const opened = sessionFor();
    const session = { ...opened, current: { ...opened.current, extensionState: new Map([['mask', initialMask]]) } };
    const firstMask = initialMask.tools.get('mask')?.({ tile: first, x: 1, y: 0 });
    const secondMask = firstMask?.tools.get('mask')?.({ tile: first, x: 2, y: 0 });
    const oversizedMask = secondMask?.tools.get('mask')?.({ tile: first, x: 3, y: 0 });
    if (!firstMask || !secondMask || !oversizedMask) throw new Error('The fixture needs three mask edits.');

    const historyBudget = 4096;
    const initial = documentReducer(initialDocument, { type: 'open', session }, historyBudget);
    const firstEdit = documentReducer(initial, { type: 'extension-state', extensionId: 'mask', state: firstMask }, historyBudget);
    const secondEdit = documentReducer(firstEdit, { type: 'extension-state', extensionId: 'mask', state: secondMask }, historyBudget);
    const guidesEdit = documentReducer(secondEdit, { type: 'guides', guides: false }, historyBudget);
    const withoutGuidesEdit = documentReducer(guidesEdit, { type: 'undo' }, historyBudget);
    const oldest = documentReducer(withoutGuidesEdit, { type: 'undo' }, historyBudget);
    expect(withoutGuidesEdit.session?.current).toBe(secondEdit.session?.current);
    expect(oldest.session?.current).toBe(firstEdit.session?.current);
    expect(documentReducer(oldest, { type: 'undo' }, historyBudget)).toBe(oldest);
    expect(documentReducer(oldest, { type: 'redo' }, historyBudget).session?.current).toBe(secondEdit.session?.current);

    expect(() => documentReducer(
      withoutGuidesEdit, { type: 'extension-state', extensionId: 'mask', state: oversizedMask }, historyBudget,
    )).toThrow('This extension edit exceeds the undo history budget.');
    expect(documentReducer(withoutGuidesEdit, { type: 'undo' }, historyBudget)).not.toBe(withoutGuidesEdit);
    expect(estimateBytes).toHaveBeenCalledTimes(4);
    expect(write).not.toHaveBeenCalled();
  });

  test('randomized setting, undo, and redo sequences preserve chronological revisions', () => {
    const store = createDocumentStore();
    const original = sessionFor();
    store.dispatch({ type: 'open', session: original });
    let random = 0x7834a2bc;
    const revisions = [0];
    let position = 0;
    let largest = 0;
    for (let step = 0; step < 200; step++) {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      const choice = (random >>> 24) % 3;
      if (choice === 0) {
        store.dispatch({ type: 'guides', guides: !(store.getState().session?.current.draft.guides) });
        revisions.splice(++position, revisions.length, ++largest);
      } else if (choice === 1) {
        store.dispatch({ type: 'undo' });
        position = Math.max(position - 1, 0);
      } else {
        store.dispatch({ type: 'redo' });
        position = Math.min(position + 1, revisions.length - 1);
      }
      expect(store.getState().session?.current.revision).toBe(revisions[position]);
    }
  });
});
