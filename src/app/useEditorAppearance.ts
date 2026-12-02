import { useLayoutEffect, useState } from 'react';
import { EDITOR_PREFERENCE_STORAGE_KEY, readEditorPreferences, writeEditorPreferences, type Theme } from './editor-preferences';

export function useEditorAppearance() {
  const [theme, setStoredTheme] = useState(() => readEditorPreferences().theme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useLayoutEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.storageArea === localStorage && (event.key === EDITOR_PREFERENCE_STORAGE_KEY || event.key === null)) {
        setStoredTheme(readEditorPreferences().theme);
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function setTheme(theme: Theme) {
    writeEditorPreferences({ theme });
    setStoredTheme(theme);
  }

  return { theme, setTheme };
}
