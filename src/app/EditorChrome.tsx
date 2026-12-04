import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react';
import type { EditorMenu } from '../extension-api/editor-extension';
import type { Theme, WorkspaceView } from './editor-preferences';
import { AppearanceMenuItems, EditorToolbar, type ToolbarMenu } from './EditorToolbar';
import { dismissPopovers, MenuItem } from './Popover';
import { errorText } from './extension-host';
import type { ArtworkEditor } from './useArtworkEditor';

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
  docks: ReactNode;
  editor: ArtworkEditor;
  menus: readonly EditorMenu[];
  onOpen: () => void;
  onNew: () => void;
  onSave: () => void;
  onExport: () => void;
  onRestore: () => void;
  onWorkspace: (workspace: WorkspaceView) => void;
  onTheme: (theme: Theme) => void;
  onMenuError: (message: string | null) => void;
}

export function EditorChrome({
  fileName, hasDocument, dirty, canSave, canExport, canRestore, workspace, workspaces, theme, docks, editor, menus,
  onOpen, onNew, onSave, onExport, onRestore, onWorkspace, onTheme, onMenuError,
}: EditorChromeProps) {
  const latestMenuAction = useRef(0);

  const fileShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || document.querySelector('dialog[open]') || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === 'o' || (key === 's' && hasDocument)) {
      event.preventDefault();
      dismissPopovers();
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
    { id: 'file', label: 'File', contents: () => <>
      <MenuItem onClick={onNew}>New tileset…</MenuItem>
      <MenuItem onClick={onOpen}>Open… <kbd>Ctrl+O</kbd></MenuItem>
      {canRestore && <MenuItem onClick={onRestore}>Restore last session</MenuItem>}
      <hr />
      <MenuItem disabled={!canSave} onClick={onSave}>Save project… <kbd>Ctrl+S</kbd></MenuItem>
      <MenuItem disabled={!canExport} onClick={onExport}>Export PNG…</MenuItem>
    </> },
    { id: 'edit', label: 'Edit', contents: () => <ArtworkEditMenuItems editor={editor} hasDocument={hasDocument} hasSelection={Boolean(editor.selection)} /> },
    { id: 'view', label: 'View', contents: () => <>
      <AppearanceMenuItems theme={theme} onTheme={onTheme} />
    </> },
    ...menus.map(({ id, label, actions }): ToolbarMenu => ({
      id: 'extension-' + id, label,
      contents: () => actions.map(({ label: actionLabel, run: runAction }) => (
        <MenuItem key={actionLabel} onClick={() => {
          const actionNumber = ++latestMenuAction.current;
          onMenuError(null);
          void Promise.resolve().then(runAction).catch((error: unknown) => {
            if (actionNumber === latestMenuAction.current) {
              onMenuError('Menu "' + label + '" action "' + actionLabel + '" failed. ' + errorText(error));
            }
          });
        }}>{actionLabel}</MenuItem>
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

  return <EditorToolbar title="Herringbone Wang Tile Editor" fileName={fileName} dirty={dirty} popupScope={editor.session?.id}
    workspace={workspace} workspaces={workspaces.map((item) => ({ ...item, disabled: !hasDocument }))}
    onWorkspace={onWorkspace} menus={toolbarMenus} docks={docks} />;
}

export function ArtworkEditMenuItems({ editor, hasDocument, hasSelection }: {
  editor: Pick<ArtworkEditor, 'canUndo' | 'canRedo' | 'dispatch' | 'swapColours'>; hasDocument: boolean; hasSelection: boolean;
}) {
  return <>
    <MenuItem disabled={!editor.canUndo} onClick={() => editor.dispatch({ type: 'undo' })}>Undo <kbd>Ctrl+Z</kbd></MenuItem>
    <MenuItem disabled={!editor.canRedo} onClick={() => editor.dispatch({ type: 'redo' })}>Redo <kbd>Ctrl+Shift+Z</kbd></MenuItem>
    <MenuItem disabled={!hasSelection} onClick={() => editor.dispatch({ type: 'select', selection: null })}>Clear selection <kbd>Esc</kbd></MenuItem>
    <hr />
    <MenuItem disabled={!hasDocument} onClick={editor.swapColours}>Swap colors <kbd>X</kbd></MenuItem>
  </>;
}
