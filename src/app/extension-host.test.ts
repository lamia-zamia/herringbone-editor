import { describe, expect, it, vi } from 'vitest';
import { checkExtensionIds, defineExtension, type JsonValue } from '../extension-api/editor-extension';
import { createAtlasTemplate } from '../format-stb/atlas-draft';
import { copyJsonValue, createOverlaySelector, createTileSelector, readExtensionData, validateWithExtensions, writeExtensionData } from './extension-host';

const base = createAtlasTemplate({ mode: 'corner', labelCounts: [1, 2, 1, 1], shortSide: 2, variantsX: 1, variantsY: 1 }, true);
const [first, second] = base.tiles;
if (!first || !second) throw new Error('The fixture needs two tiles.');
const edited = { ...first.pixels, pixels: new Uint8Array(first.pixels.pixels.length).fill(200) };

describe('extension registration', () => {
  it('rejects collisions within each namespace and allows the same names in different extensions', () => {
    const tool = { id: 'test', label: 'Test', click: () => undefined };
    const overlay = { id: 'test', label: 'Test', marks: () => [] };
    expect(() => defineExtension({ id: 'one', tools: [tool, tool] })).toThrow('Duplicate tool');
    expect(() => defineExtension({ id: 'second', overlays: [overlay, overlay] })).toThrow('Duplicate overlay');
    expect(() => defineExtension({ id: 'one:two' })).toThrow('Invalid extension ID');
    const extension = defineExtension({ id: 'one', tools: [tool], overlays: [overlay] });
    expect(() => checkExtensionIds([extension, extension])).toThrow('IDs must be unique');
    expect(() => checkExtensionIds([extension, defineExtension({ id: 'two', tools: [tool], overlays: [overlay] })])).not.toThrow();
  });
});

describe('extension validators', () => {
  it('sees edited pixels, and a failing validator does not stop the others', () => {
    const editedAlpha = defineExtension({
      id: 'edited-alpha',
      validate: ({ tiles }) => tiles.filter(({ pixels }) => pixels.pixels[3] === 200).map(({ id }) => ({ severity: 'error', code: 'edited-alpha.found', message: id })),
    });
    const broken = defineExtension({
      id: 'broken',
      validate: () => { throw new Error('boom'); },
    });
    const selectTile = createTileSelector();
    const tiles = base.tiles.map((tile) => selectTile(new Map([[first.id, edited]]), tile));
    const extensions = [broken, editedAlpha];
    expect(validateWithExtensions(extensions, { config: base.config, tiles }, readExtensionData(extensions, {}).state)).toEqual([
      { severity: 'error', code: 'extension.failed', message: 'Extension broken validator failed. Error: boom' },
      { severity: 'error', code: 'edited-alpha.found', message: first.id },
    ]);
  });
});

describe('extension overlays', () => {
  const red = { rect: { x: 0, y: 0, width: 1, height: 1 }, colour: 'red' };
  const blue = { rect: { x: 1, y: 1, width: 1, height: 1 }, colour: 'blue' };
  const marker = defineExtension<string>({
    id: 'marker',
    projectState: { version: 1, initial: first.id, read: String, write: (data) => data, estimateBytes: (data) => 2 * data.length },
    overlays: [
      { id: 'target', label: 'Target', marks: ({ id }, target) => id === target ? [red] : [] },
      { id: 'every', label: 'Every tile', marks: () => [blue] },
      {
        id: 'broken',
        label: 'Broken',
        marks: ({ id }) => {
          if (id === first.id) throw new Error('bad overlay');
          return [red];
        },
      },
    ],
  });

  it('keeps valid tile marks when an overlay fails on another tile', () => {
    const select = createOverlaySelector();
    const state = readExtensionData([marker], {}).state;
    const shown = select([marker], new Set(), base.tiles, state);
    expect(shown.marks.get(first.id)).toEqual([red, blue]);
    expect(shown.marks.get(second.id)).toEqual([blue, red]);
    expect(shown.diagnostics).toEqual([{ severity: 'warning', code: 'extension.failed', message: 'Extension marker overlay "Broken" failed. Error: bad overlay' }]);
    const filtered = select([marker], new Set(['marker:every', 'marker:broken']), base.tiles, state);
    expect(filtered.marks.get(first.id)).toEqual([red]);
    expect(filtered.marks.has(second.id)).toBe(false);
    expect(filtered.diagnostics).toEqual([]);
  });

  it('runs tile-local overlay callbacks only for the tile whose artwork changed', () => {
    const marks = vi.fn(() => [red]);
    const extension = defineExtension({ id: 'cache', overlays: [{ id: 'mark', label: 'Mark', marks }] });
    const state = readExtensionData([extension], {}).state;
    const selectTile = createTileSelector();
    const select = createOverlaySelector();
    select([extension], new Set(), base.tiles, state);
    expect(marks).toHaveBeenCalledTimes(base.tiles.length);
    const artwork = new Map([[first.id, edited]]);
    const tiles = base.tiles.map((tile) => selectTile(artwork, tile));
    select([extension], new Set(), tiles, state);
    expect(marks).toHaveBeenCalledTimes(base.tiles.length + 1);
    expect(marks).toHaveBeenLastCalledWith({ ...first, pixels: edited }, undefined, 16_385);
    select([extension], new Set(), base.tiles, state);
    expect(marks).toHaveBeenCalledTimes(base.tiles.length + 1);
    select([extension], new Set(), base.tiles, state, 1);
    expect(marks).toHaveBeenCalledTimes(2 * base.tiles.length + 1);
  });

  it('limits a large tile overlay while collecting other overlays', () => {
    const manyMarks = Array.from({ length: 200_000 }, () => red);
    const extension = defineExtension({ id: 'large', overlays: [
      { id: 'large', label: 'Large', marks: () => manyMarks },
      { id: 'last', label: 'Last', marks: () => [blue] },
    ] });
    const state = readExtensionData([extension], {}).state;
    const result = createOverlaySelector()([extension], new Set(), [first], state);
    expect(result.marks.get(first.id)).toHaveLength(16_384 + 1);
    expect(result.marks.get(first.id)?.at(-1)).toBe(blue);
    expect(result.diagnostics).toEqual([]);
    expect(result.limited).toBe(true);
  });

  it('bounds aggregate overlay collection and reports omitted marks', () => {
    const tileMarks = Array.from({ length: 16_384 }, () => red);
    const marks = vi.fn(() => tileMarks);
    const extension = defineExtension({
      id: 'dense',
      overlays: Array.from({ length: 6 }, (_, index) => ({ id: String(index), label: String(index), marks })),
    });
    const state = readExtensionData([extension], {}).state;
    const select = createOverlaySelector();
    const visible = select([extension], new Set(), [first], state);
    expect(visible.marks.get(first.id)).toHaveLength(65_536);
    expect(visible.limited).toBe(true);
    expect(marks).toHaveBeenCalledTimes(5);
    const atLimit = select([extension], new Set(['dense:4', 'dense:5']), [first], state);
    expect(atLimit.marks.get(first.id)).toHaveLength(65_536);
    expect(atLimit.limited).toBe(false);
  });
});

describe('extension project data', () => {
  const versioned = defineExtension<{ readonly names: readonly string[] }>({
    id: 'versioned',
    projectState: {
      version: 2,
      initial: { names: [] },
      read: (data, version) => {
        if (version === 1) return { names: [String(data)] };
        if (typeof data !== 'object' || data === null || !('names' in data) || !Array.isArray(data.names)) throw new Error('No names.');
        return { names: data.names.map(String) };
      },
      write: (state) => state,
      estimateBytes: (state) => state.names.reduce((bytes, name) => bytes + 8 + 2 * name.length, 32),
    },
  });
  const foreign = { version: 7, data: [1, 2] };
  const identityCodec = { version: 1, initial: null, read: (data: JsonValue) => data, write: (state: JsonValue) => state, estimateBytes: () => 32 };

  it('starts missing data from the initial state', () => {
    const { state, unknown, diagnostics } = readExtensionData([versioned], {});
    expect(state.get('versioned')?.write?.()).toEqual({ names: [] });
    expect(unknown).toEqual({});
    expect(diagnostics).toEqual([]);
  });

  it('migrates older data and keeps unavailable extension data', () => {
    const { state, unknown, diagnostics } = readExtensionData([versioned], { versioned: { version: 1, data: 'old' }, foreign });
    expect(state.get('versioned')?.write?.()).toEqual({ names: ['old'] });
    expect(unknown).toEqual({ foreign });
    expect(diagnostics).toMatchObject([{ severity: 'info', code: 'project.unknown-extension' }]);
    expect(writeExtensionData([versioned], state, unknown)).toEqual({
      data: { foreign, versioned: { version: 2, data: { names: ['old'] } } }, diagnostics: [],
    });
  });

  it('rejects newer and unreadable data', () => {
    expect(() => readExtensionData([versioned], { versioned: { version: 3, data: {} } })).toThrow('version 3. This editor reads up to version 2');
    expect(() => readExtensionData([versioned], { versioned: { version: 2, data: 5 } })).toThrow('extension versioned is unreadable. Error: No names.');
  });

  it('reports every failing writer and withholds the project data', () => {
    const throwing = defineExtension<JsonValue>({
      id: 'throwing',
      projectState: {
        ...identityCodec,
        write: () => { throw new Error('cannot encode'); },
      },
    });
    const invalid = defineExtension<JsonValue>({
      id: 'invalid',
      projectState: { ...identityCodec, write: () => ({ lost: Infinity }) },
    });
    const extensions = [throwing, versioned, invalid];
    const { state } = readExtensionData(extensions, {});
    expect(writeExtensionData(extensions, state, { foreign })).toEqual({
      data: null,
      diagnostics: [
        { severity: 'error', code: 'extension.failed', message: 'Extension throwing writer failed. Error: cannot encode' },
        { severity: 'error', code: 'extension.failed', message: expect.stringContaining('Extension invalid writer failed.') },
      ],
    });
  });

  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  it.each([
    { kind: 'an undefined result', value: undefined },
    { kind: 'an undefined array item', value: [undefined] },
    { kind: 'an infinite number', value: { nested: [Infinity] } },
    { kind: 'a map', value: new Map() },
    { kind: 'a bigint', value: BigInt(1) },
    { kind: 'a cyclic object', value: cyclic },
    { kind: 'a deeply nested object', value: Array.from({ length: 300 }).reduce((item) => [item], []) },
    { kind: 'a sparse array', value: Array(3) },
  ])('rejects $kind as project data', ({ value }) => {
    expect(() => copyJsonValue(value)).toThrow('Expected plain JSON data');
  });

  it('snapshots JSON data and preserves prototype-named extension IDs and data keys', () => {
    const extension = defineExtension<JsonValue>({ id: '__proto__', projectState: identityCodec });
    const data: { ['__proto__']: number[] } = { ['__proto__']: [7] };
    const { state } = readExtensionData([extension], { ['__proto__']: { version: 1, data } });
    const snapshot = writeExtensionData([extension], state, {});
    data.__proto__.push(8);
    expect(snapshot).toEqual({
      data: { ['__proto__']: { version: 1, data: { ['__proto__']: [7] } } },
      diagnostics: [],
    });
  });
});
