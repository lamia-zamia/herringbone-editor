import { useMemo, useState } from 'react';
import type { Diagnostic } from '../core/diagnostic';
import type { Tile } from '../core/tileset';
import type { EditorExtension, OverlayMark, PixelInspectionField, PixelTool } from '../extension-api/editor-extension';
import { EMPTY_ARTWORK, type DocumentSession, type DocumentStore } from './document-state';
import { createOverlaySelector, createTileSelector, extensionFailure, extensionKey, validateWithExtensions, withStatelessExtensions } from './extension-host';

export interface RegisteredTool {
  readonly extension: EditorExtension;
  readonly tool: EditorExtension['tools'][number];
}

export interface RegisteredPixelTool {
  readonly extension: EditorExtension;
  readonly pixelTool: PixelTool;
}

export function useExtensionHost(
  extensions: readonly EditorExtension[], session: DocumentSession | null, store: DocumentStore, extensionRevision: number,
) {
  const [selectTile] = useState(createTileSelector);
  const [selectOverlays] = useState(createOverlaySelector);
  const [hiddenOverlays, setHiddenOverlays] = useState<ReadonlySet<string>>(() => new Set(extensions.flatMap((extension) =>
    extension.overlays.filter(({ initiallyVisible }) => initiallyVisible === false).map((overlay) => extensionKey(extension, overlay)),
  )));
  const [toolFailure, setToolFailure] = useState<{ documentId: string; diagnostic: Diagnostic } | null>(null);
  const tools = useMemo<readonly RegisteredTool[]>(
    () => extensions.flatMap((extension) => extension.tools.map((tool) => ({ extension, tool }))),
    [extensions],
  );
  const pixelTools = useMemo<readonly RegisteredPixelTool[]>(
    () => extensions.flatMap((extension) => extension.pixelTools.map((pixelTool) => ({ extension, pixelTool }))),
    [extensions],
  );
  const overlays = useMemo(
    () => extensions.flatMap((extension) => extension.overlays.map((overlay) => ({ key: extensionKey(extension, overlay), label: overlay.label }))),
    [extensions],
  );
  const draft = session?.current.draft;
  const artwork = session?.current.artwork ?? EMPTY_ARTWORK;
  const authoredState = session?.current.extensionState;
  const extensionState = useMemo(() => authoredState && withStatelessExtensions(extensions, authoredState), [extensions, authoredState]);
  const sourceTiles = draft?.tiles;
  const config = draft?.config;
  const tiles = useMemo(() => extensions.length && sourceTiles ? sourceTiles.map((tile) => selectTile(artwork, tile)) : [], [extensions, sourceTiles, artwork, selectTile]);
  const visible = useMemo(() => extensionState
    ? selectOverlays(extensions, hiddenOverlays, tiles, extensionState, extensionRevision)
    : { marks: new Map<string, readonly OverlayMark[]>(), diagnostics: [], limited: false },
  [extensions, hiddenOverlays, tiles, extensionState, selectOverlays, extensionRevision]);
  const validation = useMemo(() => config && extensionState
    ? validateWithExtensions(extensions, { config, tiles }, extensionState) : [],
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Validators can read external data changed by the host.
  [extensions, config, tiles, extensionState, extensionRevision]);
  const inspectors = useMemo(() => extensions.flatMap((extension) => {
    const inspect = extensionState?.get(extension.id)?.inspectPixel;
    return inspect ? [{ extension, inspect }] : [];
  }), [extensions, extensionState]);

  const inspectPixel = (tile: Tile, x: number, y: number, rgba: number): PixelInspectionField[] => {
    if (!inspectors.length) return [];
    const target = { tile: selectTile(artwork, tile), x, y, rgba };
    return inspectors.flatMap(({ extension, inspect }) => {
      try {
        const fields = [...inspect(target)];
        if (fields.some(({ label, value }) => typeof label !== 'string' || typeof value !== 'string')) {
          throw new TypeError('Pixel inspection fields must have a text label and value.');
        }
        return fields;
      } catch (error) {
        return [{ label: 'Inspection warning', value: extensionFailure(extension, 'pixel inspector', 'warning', error).message }];
      }
    });
  };

  const clickTool = ({ extension, tool }: RegisteredTool, tile: Tile, x: number, y: number) => {
    const active = store.getState().session;
    if (!active) return;
    const instance = active.current.extensionState.get(extension.id) ?? extensionState?.get(extension.id);
    const click = instance?.tools.get(tool.id);
    if (!click) return;
    try {
      const next = click({ tile: selectTile(active.current.artwork, tile), x, y });
      setToolFailure(null);
      if (next) store.dispatch({ type: 'extension-state', extensionId: extension.id, state: next });
    } catch (error) {
      setToolFailure({ documentId: active.id, diagnostic: extensionFailure(extension, 'tool "' + tool.label + '"', 'warning', error) });
    }
  };

  const setOverlayVisible = (key: string, visible: boolean) => setHiddenOverlays((hidden) => {
    const next = new Set(hidden);
    if (visible) next.delete(key);
    else next.add(key);
    return next;
  });

  return {
    tools, pixelTools, overlays, hiddenOverlays, setOverlayVisible, marks: visible.marks, overlaysLimited: visible.limited, clickTool, validation, inspectPixel,
    hasPixelInspector: inspectors.length > 0,
    diagnostics: toolFailure && toolFailure.documentId === session?.id ? [...visible.diagnostics, toolFailure.diagnostic] : visible.diagnostics,
  };
}
