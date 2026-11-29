import { defineExtension } from '../../src/extension-api/editor-extension';

type ReviewedTileIds = ReadonlySet<string>;

export const reviewMarks = defineExtension<ReviewedTileIds>({
  id: 'review-marks',
  projectState: {
    version: 1,
    initial: new Set(),
    read(data) {
      if (!Array.isArray(data) || !data.every((id) => typeof id === 'string')) throw new Error('Reviewed tiles must be a list of tile ids.');
      return new Set(data);
    },
    write: (reviewed) => [...reviewed].sort(),
    estimateBytes: (reviewed) => {
      let bytes = 64;
      for (const id of reviewed) bytes += 48 + 2 * id.length;
      return bytes;
    },
  },
  tools: [{
    id: 'toggle-reviewed',
    label: 'Mark reviewed',
    click({ tile }, reviewed) {
      const next = new Set(reviewed);
      if (!next.delete(tile.id)) next.add(tile.id);
      return next;
    },
  }],
  overlays: [{
    id: 'reviewed',
    label: 'Reviewed tiles',
    marks: ({ id, pixels }, reviewed) => reviewed.has(id) ? [{ rect: { x: 0, y: 0, width: pixels.width, height: pixels.height }, colour: '#00b050' }] : [],
  }],
  validate({ tiles }, reviewed) {
    const unreviewed = tiles.filter(({ id }) => !reviewed.has(id)).length;
    return unreviewed === 0 ? [] : [{
      severity: 'info',
      code: 'review-marks.unreviewed',
      message: `${unreviewed} of ${tiles.length} tiles are not marked reviewed.`,
    }];
  },
});
