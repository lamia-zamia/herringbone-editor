export const WORKSPACE_DETAILS = {
  atlas: { label: 'Atlas', heading: 'Tileset atlas' },
  map: { label: 'Map', heading: 'Generated map' },
  seams: { label: 'Seams', heading: 'Seam context' },
  authoring: { label: 'Authoring', heading: 'Atlas layout' },
} as const;
export type WorkspaceView = keyof typeof WORKSPACE_DETAILS;
export type Theme = 'system' | 'light' | 'dark';
export type Dock = 'left' | 'right';

export const THEMES: readonly Theme[] = ['system', 'light', 'dark'];
export const WORKSPACES = Object.keys(WORKSPACE_DETAILS).filter((key): key is WorkspaceView => Object.hasOwn(WORKSPACE_DETAILS, key));
const STORAGE_KEY = 'herringbone-editor.appearance';

export interface EditorPreferences {
  theme: Theme;
  docks: Record<WorkspaceView, Record<Dock, boolean>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readEditorPreferences(): EditorPreferences {
  const defaults: EditorPreferences = {
    theme: 'system',
    docks: {
      atlas: { left: true, right: true },
      map: { left: false, right: false },
      seams: { left: false, right: true },
      authoring: { left: true, right: true },
    },
  };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!isRecord(stored)) return defaults;
    const theme = THEMES.find((choice) => choice === stored.theme);
    if (theme) defaults.theme = theme;
    if (!isRecord(stored.docks)) return defaults;
    for (const workspace of WORKSPACES) {
      const workspaceDocks = stored.docks[workspace];
      if (!isRecord(workspaceDocks)) continue;
      for (const dock of ['left', 'right'] as const) {
        const visible = workspaceDocks[dock];
        if (typeof visible === 'boolean') defaults.docks[workspace][dock] = visible;
      }
    }
  } catch {
    // The editor remains usable when local preferences are unavailable.
  }
  return defaults;
}

export function writeEditorPreferences(preferences: EditorPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // The in-memory preference still applies for this session.
  }
}
