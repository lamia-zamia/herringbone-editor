import { useMemo, useState } from 'react';
import type { Diagnostic } from '../core/diagnostic';
import type { Tile } from '../core/tileset';
import type { EditorExtension, OverlayMark } from '../extension-api/editor-extension';
import { EMPTY_ARTWORK, type DocumentSession, type DocumentStore } from './document-state';
import { createOverlaySelector, createTileSelector, extensionFailure, extensionKey, validateWithExtensions } from './extension-host';

export interface RegisteredTool {
  readonly extension: EditorExtension;
  readonly tool: EditorExtension['tools'][number];
}

export function useExtensionHost(
  extensions: readonly EditorExtension[], session: DocumentSession | null, store: DocumentStore, validationRevision: number,
) {
  const [selectTile] = useState(createTileSelector);
  const [selectOverlays] = useState(createOverlaySelector);
  const [hiddenOverlays, setHiddenOverlays] = useState<ReadonlySet<string>>(() => new Set());
  const [toolFailure, setToolFailure] = useState<{ documentId: string; diagnostic: Diagnostic } | null>(null);
  const tools = useMemo<readonly RegisteredTool[]>(
    () => extensions.flatMap((extension) => extension.tools.map((tool) => ({ extension, tool }))),
    [extensions],
  );
  const overlays = useMemo(
    () => extensions.flatMap((extension) => extension.overlays.map((overlay) => ({ key: extensionKey(extension, overlay), label: overlay.label }))),
    [extensions],
  );
  const draft = session?.current.draft;
  const artwork = session?.current.artwork ?? EMPTY_ARTWORK;
  const extensionState = session?.current.extensionState;
  const sourceTiles = draft?.tiles;
  const config = draft?.config;
  const tiles = useMemo(() => extensions.length && sourceTiles ? sourceTiles.map((tile) => selectTile(artwork, tile)) : [], [extensions, sourceTiles, artwork, selectTile]);
  const visible = useMemo(() => extensionState
    ? selectOverlays(extensions, hiddenOverlays, tiles, extensionState) : { marks: new Map<string, readonly OverlayMark[]>(), diagnostics: [] },
  [extensions, hiddenOverlays, tiles, extensionState, selectOverlays]);
  const validation = useMemo(() => config && extensionState
    ? validateWithExtensions(extensions, { config, tiles }, extensionState) : [],
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Validators can read external data changed by the host.
  [extensions, config, tiles, extensionState, validationRevision]);

  const clickTool = ({ extension, tool }: RegisteredTool, tile: Tile, x: number, y: number) => {
    const active = store.getState().session;
    if (!active) return;
    const click = active.current.extensionState.get(extension.id)?.tools.get(tool.id);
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
    tools, overlays, hiddenOverlays, setOverlayVisible, marks: visible.marks, clickTool, validation,
    diagnostics: toolFailure && toolFailure.documentId === session?.id ? [...visible.diagnostics, toolFailure.diagnostic] : visible.diagnostics,
  };
}
