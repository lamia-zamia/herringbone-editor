import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { checkExtensionIds, checkMenus, type EditorExtension, type EditorMenu } from '../extension-api/editor-extension';
import { App } from './App';
import './app.css';

/** Renders the editor into the page's #root element. Registration is static: pass every extension here once. */
export function mountEditor(extensions: readonly EditorExtension[], menus: readonly EditorMenu[] = []): void {
  checkExtensionIds(extensions);
  checkMenus(menus);
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('The page has no #root element');
  }
  createRoot(rootElement).render(
    <StrictMode>
      <App extensions={extensions} menus={menus} />
    </StrictMode>,
  );
}
