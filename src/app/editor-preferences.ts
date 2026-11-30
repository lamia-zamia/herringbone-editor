import type { JsonValue } from '../extension-api/editor-extension';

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
  outlines: Record<'atlas' | 'map', boolean>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

let memoryPreferences: Record<string, unknown> = {};

function readStoredPreferences(): Record<string, unknown> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return isRecord(stored) ? stored : memoryPreferences;
  } catch {
    return memoryPreferences;
  }
}

function writeStoredPreferences(value: Record<string, unknown>): void {
  memoryPreferences = value;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // In-memory preferences still apply while storage is unavailable.
  }
}

export function readExtensionPreferences(id: string): Readonly<Record<string, unknown>> {
  const extensions = readStoredPreferences().extensions;
  const extension = isRecord(extensions) ? extensions[id] : undefined;
  return isRecord(extension) ? extension : {};
}

export function writeExtensionPreferences(id: string, patch: Readonly<Record<string, JsonValue>>): void {
  const stored = readStoredPreferences();
  const extensions = isRecord(stored.extensions) ? stored.extensions : {};
  const current = extensions[id];
  writeStoredPreferences({ ...stored, extensions: { ...extensions, [id]: { ...(isRecord(current) ? current : {}), ...patch } } });
}

export function readEditorPreferences(): EditorPreferences {
  const defaults: EditorPreferences = {
    theme: 'system',
    outlines: { atlas: true, map: true },
    docks: {
      atlas: { left: true, right: true },
      map: { left: false, right: false },
      seams: { left: false, right: true },
      authoring: { left: true, right: true },
    },
  };
  try {
    const stored = readStoredPreferences();
    if (!isRecord(stored)) return defaults;
    const theme = THEMES.find((choice) => choice === stored.theme);
    if (theme) defaults.theme = theme;
    if (isRecord(stored.outlines)) {
      for (const workspace of ['atlas', 'map'] as const) {
        if (typeof stored.outlines[workspace] === 'boolean') defaults.outlines[workspace] = stored.outlines[workspace];
      }
    }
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
  writeStoredPreferences({ ...readStoredPreferences(), ...preferences });
}
