import { StrictMode, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { checkExtensionIds, checkMenus, type EditorExtension, type EditorMenu } from '../extension-api/editor-extension';
import { App, EditorWorkspace, type ArtworkWorkspaceHost } from './App';
import { artworkDocumentBinding, type ArtworkDocument } from './artwork-document';
import { openExtensionSession } from './working-session';
import './app.css';

export type { ArtworkWorkspaceControls, ArtworkWorkspaceHost } from './App';
export { EDITOR_PREFERENCE_STORAGE_KEY, readExtensionPreferences, WORKSPACES, WORKSPACE_DETAILS, writeExtensionPreferences, type WorkspaceView } from './editor-preferences';
export { AppearanceMenuItems, EditorToolbar, type RunMenuAction, type ToolbarMenu } from './EditorToolbar';
export { useEditorAppearance } from './useEditorAppearance';
export { Icon } from './Icon';
export { dismissPopovers } from './Popover';

/** Renders the editor into the page's #root element. Registration is static: pass every extension here once. */
export function mountEditor(extensions: readonly EditorExtension[], menus: readonly EditorMenu[] = []) {
  checkExtensionIds(extensions);
  checkMenus(menus);
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('The page has no #root element');
  }
  const root = createRoot(rootElement);
  for (const extension of extensions) extension.onSession?.(openExtensionSession(extension.id));
  const render = (extensionRevision: number) => root.render(
    <StrictMode>
      <App extensions={extensions} menus={menus} extensionRevision={extensionRevision} />
    </StrictMode>,
  );
  let extensionRevision = 0;
  render(extensionRevision);
  return { refreshExtensionContext: () => render(++extensionRevision) };
}

export function EmbeddedEditor({ document, extensions, host, extensionRevision = 0, active = true }: {
  document: ArtworkDocument;
  extensions: readonly EditorExtension[];
  host: ArtworkWorkspaceHost;
  extensionRevision?: number;
  active?: boolean;
}) {
  useLayoutEffect(() => {
    checkExtensionIds(extensions);
    for (const extension of extensions) extension.onSession?.(openExtensionSession(extension.id));
  }, [extensions]);
  return <EditorWorkspace key={artworkDocumentBinding(document).mountKey} documentHost={document} extensions={extensions}
    host={host} extensionRevision={extensionRevision} active={active} />;
}
