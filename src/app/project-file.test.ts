import { describe, expect, it } from 'vitest';
import { createAtlasTemplate, inspectDraft, openDraft, rebuildAtlas } from '../format-stb/atlas-draft';
import { readFileSync } from 'node:fs';
import { parseProject, serializeProject, type ProjectSnapshot } from './project-file';

const base = createAtlasTemplate({ mode: 'corner', labelCounts: [1, 2, 1, 1], shortSide: 2, variantsX: 1, variantsY: 1 }, true);
const [first, second, third, , ...retained] = base.tiles;
if (!first || !second || !third) throw new Error('Expected three source tiles in the test atlas');
const remaining = base.tiles.slice(2);
const project = {
  fileName: 'draft.png',
  draft: {
    ...openDraft(base, false),
    config: { ...base.config, variantsX: 2 },
    tiles: [{ ...first, labels: second.labels }, second, { ...third, variantY: 4 }, ...retained],
  },
  mapSettings: { seed: 42, width: 18, height: 34 },
  artwork: new Map([[first.id, { ...first.pixels, pixels: Uint8Array.from([13, 231, 111, 0, ...new Uint8Array(28)]) }]]),
  extensionData: { 'other-editor': { version: 3, data: { notes: ['kept as saved'] } } },
} satisfies ProjectSnapshot;

describe('project drafts', () => {
  it('round-trips invalid assignments, a removed tile, artwork samples and preview settings', () => {
    const reopened = parseProject(serializeProject(project));
    expect(reopened.fileName).toBe(project.fileName);
    expect(reopened.mapSettings).toEqual(project.mapSettings);
    expect(reopened.draft.guides).toBe(false);
    expect(reopened.draft.config).toEqual(project.draft.config);
    expect(reopened.draft.tiles.map((tile) => tile.id)).toEqual(project.draft.tiles.map((tile) => tile.id));
    expect(reopened.draft.tiles[0]?.pixels).toEqual(project.artwork.get(first.id));
    expect(reopened.draft.tiles[2]?.variantY).toBe(4);
    expect(reopened.draft.base.tiles).toHaveLength(base.tiles.length);
    expect(inspectDraft(reopened.draft)).toMatchObject({ exportable: false, conflicts: [expect.objectContaining({ index: 1 })] });
    expect(reopened.extensionData).toEqual(project.extensionData);
  });

  it.each([1, 2, 999])('rejects unsupported project version %i before reading the payload', (version) => {
    const file = JSON.stringify({ format: 'herringbone-wang-project', version });
    expect(() => parseProject(file)).toThrow(`Unsupported Wang project version ${version}.`);
  });

  it('keeps moved identities and never reuses a removed identity after reopening', () => {
    const draft = { ...openDraft(base, false), tiles: [{ ...first, labels: second.labels }, ...remaining] };
    const rebuilt = openDraft(rebuildAtlas(draft, project.artwork, true), false);
    const [blank] = rebuilt.tiles;
    if (!blank) throw new Error('Expected a blank rebuilt tile');
    const extensionData = { marks: { version: 1, data: { [first.id]: 'moved', [second.id]: 'removed', [blank.id]: 'new' } } };
    const reopened = parseProject(serializeProject({ ...project, draft: rebuilt, artwork: new Map(), extensionData }));
    expect(reopened.draft.tiles[0]).toMatchObject({ id: blank.id, atlasBounds: first.atlasBounds });
    expect(reopened.draft.tiles[1]).toMatchObject({ id: first.id, atlasBounds: second.atlasBounds, pixels: project.artwork.get(first.id) });
    expect(blank.id).not.toBe(second.id);
    expect(reopened.extensionData).toEqual(extensionData);

    const withoutBlank = { ...reopened.draft, tiles: reopened.draft.tiles.slice(1) };
    const refilled = rebuildAtlas(withoutBlank, new Map(), true);
    expect(refilled.tiles[0]).toMatchObject({ id: expect.any(String) });
    expect(refilled.tiles[0]?.id).not.toBe(blank.id);
    expect(refilled.tiles[0]?.id).not.toBe(second.id);
    expect(refilled.tiles[1]?.id).toBe(first.id);
  });

  it('reserves removed blank IDs even when none remain in the saved source atlas', () => {
    const original = openDraft(base, false);
    const expandedConfig = { ...base.config, variantsX: 2 };
    const expanded = openDraft(rebuildAtlas({ ...original, config: expandedConfig }, new Map(), true), false);
    const reduced = openDraft(rebuildAtlas({ ...expanded, config: base.config, tiles: original.tiles }, new Map()), false);
    const reopened = parseProject(serializeProject({ ...project, draft: reduced, artwork: new Map() }));
    const expandedAgain = rebuildAtlas({ ...reopened.draft, config: expandedConfig }, new Map(), true);
    const originalIds = new Set(original.tiles.map(({ id }) => id));
    const removedIds = new Set(expanded.tiles.map(({ id }) => id).filter((id) => !originalIds.has(id)));
    expect(removedIds.size).toBe(base.tiles.length);
    expect(expandedAgain.tiles.some(({ id }) => removedIds.has(id))).toBe(false);
  });

  it('rejects repeated references, unreadable IDs and unversioned extension data', () => {
    const text = serializeProject(project);
    const file = JSON.parse(text);
    file.tiles.push(file.tiles[0]);
    expect(() => parseProject(JSON.stringify(file))).toThrow('repeated source tile H0');
    const duplicateIds = JSON.parse(text);
    duplicateIds.sourceTileIds[1] = duplicateIds.sourceTileIds[0];
    expect(() => parseProject(JSON.stringify(duplicateIds))).toThrow('repeated source tile ID');
    const usedTileId = JSON.parse(text);
    usedTileId.sourceTileIds[1] = 'tile-0';
    expect(() => parseProject(JSON.stringify(usedTileId))).toThrow('invalid next tile ID');
    const extensionFile = JSON.parse(text);
    extensionFile.extensions.unversioned = { data: [] };
    expect(() => parseProject(JSON.stringify(extensionFile))).toThrow('unreadable data for extension unversioned');
  });

  it('rejects malformed embedded PNGs under the same limits as standalone imports', () => {
    const file = JSON.parse(serializeProject(project));
    const source = readFileSync(new URL('../../tests/fixtures/atlas/corner-full.png', import.meta.url));
    const oversized = Buffer.from(source);
    oversized.writeUInt32BE(8193, 16);
    file.sourcePng = oversized.toString('base64');
    expect(() => parseProject(JSON.stringify(file))).toThrow('8193');
    file.sourcePng = source.subarray(0, -3).toString('base64');
    expect(() => parseProject(JSON.stringify(file))).toThrow('Project source atlas');
  });

  it('keeps arbitrary JSON keys in unknown sections and rejects invalid numbers', () => {
    const file = JSON.parse(serializeProject(project));
    file.extensions = JSON.parse('{"__proto__":{"version":1,"data":{"__proto__":["中",null]}},"constructor":{"version":2,"data":123}}');
    const reopened = parseProject(JSON.stringify(file));
    expect(Object.hasOwn(reopened.extensionData, '__proto__')).toBe(true);
    expect(reopened.extensionData).toEqual(file.extensions);
    expect(() => parseProject(JSON.stringify(file).replace('123', '1e400'))).toThrow('unreadable data for extension constructor');
  });
});
