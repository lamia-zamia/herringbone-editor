import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import { THEMES, type Theme } from './editor-preferences';
import { SegmentedControl } from './controls';
import { dismissPopovers, Menu, MenuItem } from './Popover';

export type RunMenuAction = (action: () => void) => void;

export interface ToolbarMenu {
  readonly id: string;
  readonly label: string;
  readonly contents: (run: RunMenuAction) => ReactNode;
}

export function EditorToolbar<Workspace extends string>({ title, fileName, dirty, workspace, workspaces, onWorkspace, menus, actions, docks, popupScope }: {
  title: string;
  fileName?: string;
  dirty?: boolean;
  workspace?: Workspace;
  workspaces: readonly { key: Workspace; label: string; disabled?: boolean }[];
  onWorkspace: (workspace: Workspace) => void;
  menus: readonly ToolbarMenu[];
  popupScope?: string;
  actions?: ReactNode;
  docks?: ReactNode;
}) {
  const previousFile = useRef(fileName);
  useLayoutEffect(() => {
    if (previousFile.current !== undefined) dismissPopovers();
    previousFile.current = fileName;
  }, [workspace, popupScope, fileName]);

  return <header className="editor-chrome">
    <span className="editor-brand"><Icon name="blocks" size={19} /></span>
    <h1 className="screen-reader-only">{title}</h1>
    <nav className="editor-menu-bar" aria-label="Editor commands">
      {menus.map(({ id, label, contents }) => <Menu key={id} trigger={label} triggerProps={{ className: 'chrome-button' }}>
        {(close) => contents((action) => { close(); action(); })}
      </Menu>)}
    </nav>
    <nav className="editor-workspaces" aria-label="Workspace">
      <SegmentedControl label="Workspace" navigation value={workspace} onChange={(next) => {
        if (next !== workspace) dismissPopovers();
        onWorkspace(next);
      }}
        options={workspaces.map(({ key, ...option }) => ({ ...option, value: key }))} />
    </nav>
    <div className="editor-project">
      {fileName && <span className="editor-filename" title={fileName}><span>{fileName}</span>{dirty && <span> · Unsaved</span>}</span>}
    </div>
    {actions && <div className="editor-actions">{actions}</div>}
    {docks && <div className="editor-docks" role="group" aria-label="Dock visibility">{docks}</div>}
  </header>;
}

export function AppearanceMenuItems({ theme, onTheme }: {
  theme: Theme; onTheme: (theme: Theme) => void;
}) {
  return <>
    <span className="menu-label">Appearance</span>
    {THEMES.map((choice) => (
      <MenuItem key={choice} className="theme-option" aria-pressed={theme === choice}
        onClick={() => onTheme(choice)}>{choice}</MenuItem>
    ))}
  </>;
}
