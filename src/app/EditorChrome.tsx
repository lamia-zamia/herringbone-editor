import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { EditorMenu } from '../extension-api/editor-extension';
import { Icon } from './Icon';
import { THEMES, type Dock, type Theme, type WorkspaceView } from './editor-preferences';
import { errorText } from './extension-host';
import type { ArtworkEditor } from './useArtworkEditor';
import { usePopoverDismissal } from './usePopoverDismissal';

const DOCK_NAMES = { left: 'Tile browser', right: 'Inspector' } as const;
const SOURCE_CODE = 'https://github.com/lamia-zamia/herringbone-editor';

interface EditorChromeProps {
  standalone: boolean;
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
  standalone, fileName, hasDocument, dirty, canSave, canExport, canRestore, workspace, workspaces, theme, docks, editor, menus,
  onOpen, onNew, onSave, onExport, onRestore, onWorkspace, onTheme, onToggleDock, onMenuError,
}: EditorChromeProps) {
  const id = useId();
  const header = useRef<HTMLElement>(null);
  const latestMenuAction = useRef(0);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  const fileShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === 'o' || (key === 's' && hasDocument)) {
      event.preventDefault();
      setOpenMenu(null);
      if (key === 'o') onOpen();
      else onSave();
    }
  });

  useEffect(() => {
    if (!standalone) return;
    const keydown = (event: globalThis.KeyboardEvent) => fileShortcut(event);
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [standalone]);

  const close = (restoreFocus: boolean) => {
    if (restoreFocus && openMenu) document.getElementById(id + openMenu + '-trigger')?.focus();
    setOpenMenu(null);
  };
  usePopoverDismissal(header, openMenu !== null, close);

  const run = (action: () => void) => {
    close(true);
    action();
  };

  const navigateMenu = (event: KeyboardEvent<HTMLElement>) => {
    if (!openMenu) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-editor-popup] :is(button:not(:disabled), a[href])')];
      if (!items.length) return;
      event.preventDefault();
      const focused = items.findIndex((item) => item === document.activeElement);
      const next = event.key === 'Home' || (focused < 0 && event.key === 'ArrowDown') ? 0
        : event.key === 'End' || focused < 0 ? items.length - 1
          : (focused + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  };

  const menu = (name: string, label: string, contents: ReactNode) => (
    <div className="menu-anchor" key={name}>
      <button type="button" className="chrome-button"
        id={id + name + '-trigger'} data-editor-menu={name} aria-expanded={openMenu === name} aria-controls={id + name + '-popup'}
        onClick={() => setOpenMenu(openMenu === name ? null : name)}>
        {label}
      </button>
      <div id={id + name + '-popup'} className="editor-menu" data-editor-popup={openMenu === name || undefined} hidden={openMenu !== name}>
        {contents}
      </div>
    </div>
  );

  return (
    <header className="editor-chrome" ref={header}>
      <span className="editor-brand"><Icon name="blocks" size={19} /></span>
      <h1 className="screen-reader-only">Herringbone Wang Tile Editor</h1>
      <nav className="editor-menu-bar" aria-label="Editor commands" onKeyDown={navigateMenu}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpenMenu(null); }}>
        {standalone && menu('file', 'File', <>
          <button type="button" onClick={() => run(onNew)}>New tileset…</button>
          <button type="button" onClick={() => run(onOpen)}>Open… <kbd>Ctrl+O</kbd></button>
          {canRestore && <button type="button" onClick={() => run(onRestore)}>Restore last session</button>}
          <hr />
          <button type="button" disabled={!canSave} onClick={() => run(onSave)}>Save project… <kbd>Ctrl+S</kbd></button>
          <button type="button" disabled={!canExport} onClick={() => run(onExport)}>Export PNG…</button>
        </>)}
        {menu('edit', 'Edit', <>
          <button type="button" disabled={!editor.canUndo} onClick={() => run(() => editor.dispatch({ type: 'undo' }))}>Undo <kbd>Ctrl+Z</kbd></button>
          <button type="button" disabled={!editor.canRedo} onClick={() => run(() => editor.dispatch({ type: 'redo' }))}>Redo <kbd>Ctrl+Shift+Z</kbd></button>
          <button type="button" disabled={!editor.selection} onClick={() => run(() => editor.dispatch({ type: 'select', selection: null }))}>Clear selection <kbd>Esc</kbd></button>
          <hr />
          <button type="button" disabled={!hasDocument} onClick={() => run(editor.swapColours)}>Swap colors <kbd>X</kbd></button>
        </>)}
        {menu('view', 'View', <>
          {(['left', 'right'] as const).map((dock) => (
            <button key={dock} type="button" aria-pressed={docks[dock]} disabled={!hasDocument}
              onClick={() => run(() => onToggleDock(dock))}>{DOCK_NAMES[dock]}</button>
          ))}
          <hr />
          <span className="menu-label">Appearance</span>
          {THEMES.map((choice) => (
            <button key={choice} type="button" className="theme-option" aria-pressed={theme === choice}
              onClick={() => run(() => onTheme(choice))}>{choice}</button>
          ))}
        </>)}
        {menus.map(({ id, label, actions }) => menu('extension-' + id, label, actions.map(({ label: actionLabel, run: runAction }) => (
          <button type="button" key={actionLabel} onClick={async () => {
            const actionNumber = ++latestMenuAction.current;
            close(true);
            onMenuError(null);
            try {
              await runAction();
            } catch (error) {
              if (actionNumber === latestMenuAction.current) {
                onMenuError('Menu "' + label + '" action "' + actionLabel + '" failed. ' + errorText(error));
              }
            }
          }}>{actionLabel}</button>
        ))))}
        {menu('help', 'Help', <>
          <a className="button" href={SOURCE_CODE} target="_blank" rel="noopener" onClick={() => close(true)}>Source code</a>
          <a className="button" href={import.meta.env.DEV ? SOURCE_CODE + '/blob/main/LICENSE' : import.meta.env.BASE_URL + 'LICENSE.txt'}
            target="_blank" rel="noopener" onClick={() => close(true)}>License (AGPL v3)</a>
          {!import.meta.env.DEV && <a className="button" href={import.meta.env.BASE_URL + 'third-party-licenses.txt'}
            target="_blank" rel="noopener" onClick={() => close(true)}>Third-party notices</a>}
        </>)}
      </nav>
      <nav className="editor-workspaces" aria-label="Workspace">
        <div className="workspace-switcher">
          {workspaces.map(({ key, label }) => (
            <button key={key} type="button" disabled={!hasDocument} aria-current={key === workspace ? 'page' : undefined}
              onClick={() => { setOpenMenu(null); onWorkspace(key); }}>{label}</button>
          ))}
        </div>
      </nav>
      {fileName && <span className="editor-filename" title={fileName}>{fileName}{dirty && ' · Unsaved'}</span>}
    </header>
  );
}
