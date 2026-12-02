import { StrictMode, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { checkExtensionIds, checkMenus, type EditorExtension, type EditorMenu } from '../extension-api/editor-extension';
import { App } from './App';
import { artworkDocumentBinding, type ArtworkDocument } from './artwork-document';
import { openExtensionSession } from './working-session';
import './app.css';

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

const noMenus: readonly EditorMenu[] = [];

export function EmbeddedEditor({ document, extensions, extensionRevision = 0, active = true, menus = noMenus }: {
  document: ArtworkDocument;
  extensions: readonly EditorExtension[];
  extensionRevision?: number;
  active?: boolean;
  menus?: readonly EditorMenu[];
}) {
  useLayoutEffect(() => {
    checkExtensionIds(extensions);
    for (const extension of extensions) extension.onSession?.(openExtensionSession(extension.id));
  }, [extensions]);
  useLayoutEffect(() => { checkMenus(menus); }, [menus]);
  return <App key={artworkDocumentBinding(document).mountKey} documentHost={document} extensions={extensions} menus={menus}
    extensionRevision={extensionRevision} active={active} />;
}
