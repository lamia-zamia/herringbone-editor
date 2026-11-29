import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { checkExtensionIds, type EditorExtension } from '../extension-api/editor-extension';
import { App } from './App';
import './app.css';

/** Renders the editor into the page's #root element. Registration is static: pass every extension here once. */
export function mountEditor(extensions: readonly EditorExtension[]): void {
  checkExtensionIds(extensions);
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('The page has no #root element');
  }
  createRoot(rootElement).render(
    <StrictMode>
      <App extensions={extensions} />
    </StrictMode>,
  );
}
