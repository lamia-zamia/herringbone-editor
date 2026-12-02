import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { EditorMenu } from '../extension-api/editor-extension';
import type { Dock, Theme, WorkspaceView } from './editor-preferences';
import { AppearanceMenuItems, EditorToolbar, type RunMenuAction, type ToolbarMenu } from './EditorToolbar';
import { errorText } from './extension-host';
import type { ArtworkEditor } from './useArtworkEditor';

const DOCK_NAMES = { left: 'Tile browser', right: 'Inspector' } as const;
const SOURCE_CODE = 'https://github.com/lamia-zamia/herringbone-editor';

interface EditorChromeProps {
  fileName?: string;
  hasDocument: boolean;
  dirty: boolean;
  canSave: boolean;
  canExport: boolean;
  canRestore: boolean;
  workspace: WorkspaceView;
  workspaces: readonly { key: WorkspaceView; label: string }[];
  theme: Theme;
  docks: Record<Dock, boolean>;
  editor: ArtworkEditor;
  menus: readonly EditorMenu[];
  onOpen: () => void;
  onNew: () => void;
  onSave: () => void;
  onExport: () => void;
  onRestore: () => void;
  onWorkspace: (workspace: WorkspaceView) => void;
  onTheme: (theme: Theme) => void;
  onToggleDock: (dock: Dock) => void;
  onMenuError: (message: string | null) => void;
}

export function EditorChrome({
  fileName, hasDocument, dirty, canSave, canExport, canRestore, workspace, workspaces, theme, docks, editor, menus,
  onOpen, onNew, onSave, onExport, onRestore, onWorkspace, onTheme, onToggleDock, onMenuError,
}: EditorChromeProps) {
  const latestMenuAction = useRef(0);
  const menuSelection = useState<string | null>(null);

  const fileShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || document.querySelector('dialog[open]') || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === 'o' || (key === 's' && hasDocument)) {
      event.preventDefault();
      menuSelection[1](null);
      if (key === 'o') onOpen();
      else onSave();
    }
  });

  useEffect(() => {
    const keydown = (event: globalThis.KeyboardEvent) => fileShortcut(event);
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, []);


  const toolbarMenus: ToolbarMenu[] = [
    { id: 'file', label: 'File', contents: (run) => <>
      <button type="button" onClick={() => run(onNew)}>New tileset…</button>
      <button type="button" onClick={() => run(onOpen)}>Open… <kbd>Ctrl+O</kbd></button>
      {canRestore && <button type="button" onClick={() => run(onRestore)}>Restore last session</button>}
      <hr />
      <button type="button" disabled={!canSave} onClick={() => run(onSave)}>Save project… <kbd>Ctrl+S</kbd></button>
      <button type="button" disabled={!canExport} onClick={() => run(onExport)}>Export PNG…</button>
    </> },
    { id: 'edit', label: 'Edit', contents: (run) => <ArtworkEditMenuItems editor={editor} hasDocument={hasDocument} run={run} /> },
    { id: 'view', label: 'View', contents: (run) => <>
      {(['left', 'right'] as const).map((dock) => (
        <button key={dock} type="button" aria-pressed={docks[dock]} disabled={!hasDocument}
          onClick={() => run(() => onToggleDock(dock))}>{DOCK_NAMES[dock]}</button>
      ))}
      <hr />
      <AppearanceMenuItems theme={theme} onTheme={onTheme} run={run} />
    </> },
    ...menus.map(({ id, label, actions }): ToolbarMenu => ({
      id: 'extension-' + id, label,
      contents: (run) => actions.map(({ label: actionLabel, run: runAction }) => (
        <button type="button" key={actionLabel} onClick={() => run(() => {
          const actionNumber = ++latestMenuAction.current;
          onMenuError(null);
          void Promise.resolve().then(runAction).catch((error: unknown) => {
            if (actionNumber === latestMenuAction.current) {
              onMenuError('Menu "' + label + '" action "' + actionLabel + '" failed. ' + errorText(error));
            }
          });
        })}>{actionLabel}</button>
      )),
    })),
    { id: 'help', label: 'Help', contents: (run) => <>
      <a className="button" href={SOURCE_CODE} target="_blank" rel="noopener" onClick={() => run(() => undefined)}>Source code</a>
      <a className="button" href={import.meta.env.DEV ? SOURCE_CODE + '/blob/main/LICENSE' : import.meta.env.BASE_URL + 'LICENSE.txt'}
        target="_blank" rel="noopener" onClick={() => run(() => undefined)}>License (AGPL v3)</a>
      {!import.meta.env.DEV && <a className="button" href={import.meta.env.BASE_URL + 'third-party-licenses.txt'}
        target="_blank" rel="noopener" onClick={() => run(() => undefined)}>Third-party notices</a>}
    </> },
  ];

  return <EditorToolbar title="Herringbone Wang Tile Editor" fileName={fileName} dirty={dirty}
    workspace={workspace} workspaces={workspaces.map((item) => ({ ...item, disabled: !hasDocument }))}
    onWorkspace={onWorkspace} menus={toolbarMenus} menuSelection={menuSelection} />;
}

export function ArtworkEditMenuItems({ editor, hasDocument, run }: {
  editor: ArtworkEditor; hasDocument: boolean; run: RunMenuAction;
}) {
  return <>
    <button type="button" disabled={!editor.canUndo} onClick={() => run(() => editor.dispatch({ type: 'undo' }))}>Undo <kbd>Ctrl+Z</kbd></button>
    <button type="button" disabled={!editor.canRedo} onClick={() => run(() => editor.dispatch({ type: 'redo' }))}>Redo <kbd>Ctrl+Shift+Z</kbd></button>
    <button type="button" disabled={!editor.selection} onClick={() => run(() => editor.dispatch({ type: 'select', selection: null }))}>Clear selection <kbd>Esc</kbd></button>
    <hr />
    <button type="button" disabled={!hasDocument} onClick={() => run(editor.swapColours)}>Swap colors <kbd>X</kbd></button>
  </>;
}
