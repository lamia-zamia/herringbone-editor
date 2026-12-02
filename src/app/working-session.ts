import type { ExtensionSessionSettings, ExtensionUiSettings, JsonValue } from '../extension-api/editor-extension';
import type { PixelPoint } from './artwork';
import { readExtensionPreferences, writeExtensionPreferences } from './editor-preferences';
import { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';

type Fields = Readonly<Record<string, JsonValue>>;

interface TabRecovery {
  preferred?: string;
  extensions?: Fields;
  sessions: Record<string, Fields>;
}

// GitHub Pages project sites of one owner share an origin.
export const recoveryScope = location.pathname.replace(/\/(?:index\.html)?$/, '') + '/';
export const recoveryIndexKey = (scope: string) => 'recent-projects:' + scope;
const storageKey = recoveryIndexKey(recoveryScope);
const maxSessions = 16;
let tabRecovery: TabRecovery | undefined;

export function isSettingsRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readTabRecovery(): TabRecovery {
  if (tabRecovery) return tabRecovery;
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (stored && /^[0-9a-f-]{36}$/i.test(stored)) return tabRecovery = { preferred: stored, sessions: {} };
    const parsed: unknown = stored && JSON.parse(stored);
    if (isSettingsRecord(parsed)) {
      const sessions = isSettingsRecord(parsed.sessions) ? Object.fromEntries(Object.entries(parsed.sessions).filter(
        (entry): entry is [string, Fields] => entry[0].length > 0 && entry[0].length <= 1024 && isSettingsRecord(entry[1]),
      )) : {};
      return tabRecovery = {
        preferred: typeof parsed.preferred === 'string' ? parsed.preferred : undefined,
        extensions: isSettingsRecord(parsed.extensions) ? parsed.extensions as Fields : undefined,
        sessions,
      };
    }
  } catch {
    // Recovery settings remain available in memory when browser storage is blocked.
  }
  return tabRecovery = { sessions: {} };
}

function writeTabRecovery(): void {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(readTabRecovery()));
  } catch {
    // Recovery settings remain available in memory when browser storage is blocked.
  }
}

export const recoveryPreference = () => readTabRecovery().preferred;

export function preferRecovery(id: string): void {
  readTabRecovery().preferred = id;
  writeTabRecovery();
}

function extensionSettings(id: string, read: () => Fields, write: (patch: Fields) => void) {
  const section = 'extension:' + id;
  return {
    readPreferences: () => readExtensionPreferences(id),
    writePreferences: (patch: Fields) => writeExtensionPreferences(id, patch),
    readSession: () => readExtensionFields(read(), section),
    writeSession: (patch: Fields) => write({ [section]: { ...readExtensionFields(read(), section), ...patch } }),
  };
}

function readExtensionFields(fields: Fields | undefined, section: string): Fields {
  const stored = fields?.[section];
  return isSettingsRecord(stored) ? stored : {};
}

export function openExtensionSession(id: string): ExtensionSessionSettings {
  const tab = readTabRecovery();
  return {
    ...extensionSettings(id, () => tab.extensions ?? {}, (patch) => {
      tab.extensions = { ...tab.extensions, ...patch };
      writeTabRecovery();
    }),
    readPreviousDocument: () => readExtensionFields(
      (tab.preferred && tab.sessions[tab.preferred]) || Object.values(tab.sessions).at(-1),
      'extension:' + id,
    ),
  };
}

export function openWorkingSession(documentId: string, recoveredId?: string) {
  const tab = readTabRecovery();
  const extensions = new Map<string, ExtensionUiSettings>();
  let sourceId = recoveredId;
  const storedId = sourceId ?? documentId;
  let fields = Object.hasOwn(tab.sessions, storedId) ? tab.sessions[storedId] ?? {} : {};
  const write = (patch: Fields) => {
    fields = { ...fields, ...patch };
    const entries = Object.entries(tab.sessions).filter(([id]) => id !== documentId && id !== sourceId);
    entries.push([documentId, fields]);
    if (sourceId) entries.push([sourceId, fields]);
    tab.sessions = Object.fromEntries(entries.slice(-maxSessions));
    writeTabRecovery();
  };
  return {
    documentId,
    read: (): Readonly<Record<string, unknown>> => fields,
    write,
    saved() {
      write({});
      sourceId = undefined;
    },
    extension(id: string): ExtensionUiSettings {
      const existing = extensions.get(id);
      if (existing) return existing;
      const settings: ExtensionUiSettings = { documentId, ...extensionSettings(id, () => fields, write) };
      extensions.set(id, settings);
      return settings;
    },
  };
}

export type WorkingSession = ReturnType<typeof openWorkingSession>;

export interface Camera {
  readonly zoom: number;
  readonly center: PixelPoint;
}

export function readCamera(fields: Readonly<Record<string, unknown>>, key: string, maxZoom = 64): Camera | null {
  const camera = fields[key];
  if (!isSettingsRecord(camera) || !isSettingsRecord(camera.center)) return null;
  const { zoom, center: { x, y } } = camera;
  return typeof zoom === 'number' && zoom > 0 && zoom <= maxZoom && typeof x === 'number' && typeof y === 'number'
    && Math.abs(x) <= 1e9 && Math.abs(y) <= 1e9 ? { zoom, center: { x, y } } : null;
}

export function writeCamera(session: WorkingSession, key: string, camera: Camera | null): void {
  session.write({ [key]: camera ? { zoom: camera.zoom, center: { x: camera.center.x, y: camera.center.y } } : null });
}

export function readMapSettings(fields: Readonly<Record<string, unknown>>, fallback: MapSettings, shortSide: number): MapSettings {
  const settings = fields.map;
  if (!isSettingsRecord(settings)) return fallback;
  const dimensionLimit = mapSizeLimit(shortSide);
  const { seed, width, height } = settings;
  return typeof seed === 'number' && Number.isInteger(seed) && seed >= 0 && seed <= MAX_SEED
    && typeof width === 'number' && Number.isInteger(width) && width > 0 && width <= dimensionLimit
    && typeof height === 'number' && Number.isInteger(height) && height > 0 && height <= dimensionLimit
    ? { seed, width, height } : fallback;
}
