import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from './Icon';
import { THEMES, type Theme } from './editor-preferences';
import { usePopoverDismissal } from './usePopoverDismissal';

export type RunMenuAction = (action: () => void) => void;

export type ToolbarMenuSelection = readonly [open: string | null, select: (menu: string | null) => void];

export interface ToolbarMenu {
  readonly id: string;
  readonly label: string;
  readonly contents: (run: RunMenuAction) => ReactNode;
}

export function EditorToolbar<Workspace extends string>({ title, fileName, dirty, workspace, workspaces, onWorkspace, menus, menuSelection, actions, docks }: {
  title: string;
  fileName?: string;
  dirty?: boolean;
  workspace?: Workspace;
  workspaces: readonly { key: Workspace; label: string; disabled?: boolean }[];
  onWorkspace: (workspace: Workspace) => void;
  menus: readonly ToolbarMenu[];
  menuSelection?: ToolbarMenuSelection;
  actions?: ReactNode;
  docks?: ReactNode;
}) {
  const id = useId();
  const header = useRef<HTMLElement>(null);
  const localSelection = useState<string | null>(null);
  const [openMenu, setOpenMenu] = menuSelection ?? localSelection;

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
    if (!openMenu || event.target instanceof Element && event.target.closest('input, textarea, select')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-editor-popup] :is(button:not(:disabled), a[href])')].filter((item) => item.getClientRects().length > 0);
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

  return <header className="editor-chrome" ref={header}>
    <span className="editor-brand"><Icon name="blocks" size={19} /></span>
    <h1 className="screen-reader-only">{title}</h1>
    <nav className="editor-menu-bar" aria-label="Editor commands" onKeyDown={navigateMenu}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpenMenu(null); }}>
      {menus.map(({ id, label, contents }) => menu(id, label, contents(run)))}
    </nav>
    <nav className="editor-workspaces" aria-label="Workspace">
      <div className="workspace-switcher">
        {workspaces.map(({ key, label, disabled }) => (
          <button key={key} type="button" disabled={disabled} aria-current={key === workspace ? 'page' : undefined}
            onClick={() => { setOpenMenu(null); onWorkspace(key); }}>{label}</button>
        ))}
      </div>
    </nav>
    <div className="editor-project">
      {fileName && <span className="editor-filename" title={fileName}><span>{fileName}</span>{dirty && <span> · Unsaved</span>}</span>}
    </div>
    {actions && <div className="editor-actions">{actions}</div>}
    {docks && <div className="editor-docks" role="group" aria-label="Dock visibility">{docks}</div>}
  </header>;
}

export function AppearanceMenuItems({ theme, onTheme, run }: {
  theme: Theme; onTheme: (theme: Theme) => void; run: RunMenuAction;
}) {
  return <>
    <span className="menu-label">Appearance</span>
    {THEMES.map((choice) => (
      <button key={choice} type="button" className="theme-option" aria-pressed={theme === choice}
        onClick={() => run(() => onTheme(choice))}>{choice}</button>
    ))}
  </>;
}
