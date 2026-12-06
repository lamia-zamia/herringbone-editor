export async function artworkWorkload(name) {
  const { createAtlasTemplate, openDraft } = await import('../src/format-stb/atlas-draft.ts');
  const { documentReducer, initialDocument } = await import('../src/app/document-state.ts');
  const { previewSource } = await import('../src/app/artwork-preview-source.ts');
  const { placementSurface } = await import('../src/app/map-surface.ts');
  const { generateMap } = await import('../src/generator/generate-map.ts');
  const { mulberry32 } = await import('../src/generator/random.ts');
  const { rectContains } = await import('../src/core/rgba-image.ts');

  const size = { width: 4096, height: 2048 };
  const tileset = createAtlasTemplate({
    mode: 'corner', shortSide: 128, labelCounts: [1, 1, 1, 1], variantsX: 2, variantsY: 2,
  }, false);
  const { placements, diagnostics } = generateMap(tileset, size, mulberry32(1234));
  if (diagnostics.length) throw new Error('The benchmark map needs a complete layout.');
  const surface = placementSurface(tileset, { ...size, placements });
  const [tile] = tileset.tiles;
  const original = documentReducer(initialDocument, {
    type: 'open',
    session: {
      id: 'benchmark', fileName: 'benchmark.png', unknownExtensionData: {}, untouchedRecovery: false,
      savedRevision: 0, nextTileId: 0,
      current: { draft: openDraft(tileset), artwork: new Map(), extensionState: new Map(),
        mapSettings: { ...size, seed: 1234 }, revision: 0 },
    },
  });
  const originalVersion = original.session.current;

  if (name === 'artwork-stroke') {
    const colour = 0x12345600;
    const stepsPerEvent = 32;
    const y = 723;
    const targets = Array.from({ length: size.width / stepsPerEvent }, (_, index) => {
      const byTile = new Map();
      for (let x = index * stepsPerEvent; x < (index + 1) * stepsPerEvent; x++) {
        const { rect, tile } = surface.placements.find(({ rect }) => rectContains(rect, x, y));
        if (!byTile.has(tile)) byTile.set(tile, []);
        byTile.get(tile).push({ x: x - rect.x, y: y - rect.y });
      }
      return byTile;
    });
    const [first, ...rest] = targets;
    return {
      operation: () => {
        let edited = documentReducer(original, {
          type: 'stroke-start', targets: first, operation: { apply: () => colour }, paint: true,
        });
        for (const targets of rest) edited = documentReducer(edited, { type: 'stroke-drag', targets });
        return documentReducer(edited, { type: 'finish' });
      },
      verify: ({ session, undo }) => undo.length === 1 && session.current.artwork.size > 1
        && [...session.current.artwork.values()].every(({ pixels }) => pixels.indexOf(0x56) >= 0),
    };
  }

  if (name === 'artwork-incremental-preview') {
    const source = previewSource(surface, originalVersion.artwork);
    const firstPlacement = surface.placements[0];
    const sourceTile = firstPlacement.tile;
    const localX = Math.max(0, -firstPlacement.rect.x);
    const localY = Math.max(0, -firstPlacement.rect.y);
    const targets = new Map([[sourceTile, [{ x: localX, y: localY }]]]);
    const instances = surface.placements.filter(({ tile, rect }) => tile === sourceTile
      && rect.x + localX >= 0 && rect.x + localX < size.width
      && rect.y + localY >= 0 && rect.y + localY < size.height).length;
    if (instances < 2) throw new Error('The benchmark map needs repeated instances.');
    return {
      operation: () => {
        const edited = documentReducer(original, {
          type: 'stroke-start', targets, operation: { apply: (rgba) => (rgba ^ 0x21000000) >>> 0 },
        });
        return previewSource(surface, edited.session.current.artwork).changesSince(source);
      },
      verify: (changes) => changes.length === 1 && changes[0].placements.length === instances
        && changes[0].bounds.width === 1 && changes[0].bounds.height === 1,
    };
  }

  const { width, height } = tile.pixels;
  const selection = { tileId: tile.id, rect: { x: 0, y: 0, width, height } };
  const transform = () => {
    const selected = documentReducer(original, { type: 'select', selection });
    return documentReducer(selected, {
      type: 'transform-selection', transform: (rgba) => (rgba ^ 0x21000000) >>> 0,
    });
  };
  if (name === 'artwork-selection') {
    return {
      operation: transform,
      verify: ({ session, undo }) => undo.length === 1 && session.current.artwork.get(tile.id)?.pixels.every(
        (value, offset) => value === (offset % 4 === 0 ? tile.pixels.pixels[offset] ^ 0x21 : tile.pixels.pixels[offset]),
      ),
    };
  }
  if (name === 'artwork-undo-redo') {
    const edited = transform();
    return {
      operation: () => {
        const undone = documentReducer(edited, { type: 'undo' });
        const redone = documentReducer(undone, { type: 'redo' });
        return { undone, redone };
      },
      verify: ({ undone, redone }) => undone.session.current === originalVersion
        && redone.session.current === edited.session.current,
    };
  }
  throw new RangeError(`Unknown artwork workload: ${name}`);
}
