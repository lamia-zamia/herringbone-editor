import { describe, expect, it } from 'vitest';
import { readExtensionData, writeExtensionData } from '../../src/app/extension-host';
import { parseProject, serializeProject } from '../../src/app/project-file';
import { createAtlasTemplate, openDraft } from '../../src/format-stb/atlas-draft';
import { reviewMarks } from './review-marks';

const base = createAtlasTemplate({ mode: 'edge', labelCounts: [1, 1, 1, 1, 1, 1], shortSide: 3, variantsX: 1, variantsY: 1 }, true);
const [first, second] = base.tiles;
if (!first || !second) throw new Error('The fixture needs two tiles.');

describe('review marks example extension', () => {
  it('toggles a tile, outlines it and reports the unreviewed rest', () => {
    const unmarked = reviewMarks.initialize();
    const reviewed = unmarked.tools.get('toggle-reviewed')?.({ tile: first, x: 0, y: 0 });
    expect(reviewed?.write?.()).toEqual([first.id]);
    expect(reviewed?.tools.get('toggle-reviewed')?.({ tile: first, x: 2, y: 1 })?.write?.()).toEqual([]);
    expect(reviewed?.overlays.get('reviewed')?.(first, 1)).toEqual([{ rect: { x: 0, y: 0, width: 6, height: 3 }, colour: '#00b050' }]);
    expect(reviewed?.overlays.get('reviewed')?.(second, 1)).toEqual([]);
    expect(reviewed?.validate?.(base)).toEqual([{
      severity: 'info',
      code: 'review-marks.unreviewed',
      message: (base.tiles.length - 1) + ' of ' + base.tiles.length + ' tiles are not marked reviewed.',
    }]);
  });

  it('saves reviewed tiles in a project file that the generic editor keeps unchanged', () => {
    const saved = { 'review-marks': { version: 1, data: [first.id, second.id].sort() } };
    const { state } = readExtensionData([reviewMarks], saved);
    const { data, diagnostics } = writeExtensionData([reviewMarks], state, {});
    expect(diagnostics).toEqual([]);
    if (!data) throw new Error('Review data could not be serialized.');
    const text = serializeProject({
      fileName: 'reviewed.png',
      draft: openDraft(base),
      artwork: new Map(),
      mapSettings: { seed: 1, width: 12, height: 12 },
      extensionData: data,
    });
    expect(JSON.parse(text).extensions).toEqual(saved);
    const { extensionData } = parseProject(text);
    expect(readExtensionData([reviewMarks], extensionData).state.get('review-marks')?.write?.()).toEqual(saved['review-marks'].data);
    const generic = readExtensionData([], extensionData);
    expect(writeExtensionData([], generic.state, generic.unknown)).toEqual({ data: saved, diagnostics: [] });
    expect(() => readExtensionData([reviewMarks], { 'review-marks': { version: 1, data: [3] } })).toThrow('list of tile ids');
  });
});
