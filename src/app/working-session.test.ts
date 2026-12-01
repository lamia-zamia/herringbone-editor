/// <reference lib="dom" />

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const tabStorageKey = 'recent-projects:/editor/';
const sourceId = '00000000-0000-4000-8000-000000000001';
const copyId = '00000000-0000-4000-8000-000000000002';
const unrelatedId = '00000000-0000-4000-8000-000000000003';
const fallback = { seed: 1, width: 64, height: 64 };

function storage(initial: Readonly<Record<string, string>> = {}) {
  const contents = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => contents.get(key) ?? null,
    setItem: (key: string, value: string) => contents.set(key, value),
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('location', { pathname: '/editor/' });
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal('localStorage', storage());
});

afterEach(() => vi.unstubAllGlobals());

test('recovers working state by snapshot ID and promotes a saved copy independently', async () => {
  const { openWorkingSession, preferRecovery, recoveryPreference } = await import('./working-session');
  const source = openWorkingSession(sourceId);
  const extension = source.extension('demo');
  extension.writeSession({ biome: 'source.xml' });
  extension.writeSession({ origin: -4 });
  extension.writePreferences({ mode: 'textured' });
  source.write({ workspace: 'map' });
  preferRecovery(sourceId);
  expect(recoveryPreference()).toBe(sourceId);

  vi.resetModules();
  const reloaded = await import('./working-session');
  const copy = reloaded.openWorkingSession(copyId, sourceId);
  expect(copy.read().workspace).toBe('map');
  expect(copy.extension('demo').readSession()).toEqual({ biome: 'source.xml', origin: -4 });
  copy.write({ workspace: 'atlas' });
  copy.saved();
  copy.write({ workspace: 'seams' });

  expect(reloaded.openWorkingSession(copyId, sourceId).read().workspace).toBe('atlas');
  expect(reloaded.openWorkingSession(unrelatedId, copyId).read().workspace).toBe('seams');
  const newDocument = reloaded.openWorkingSession(unrelatedId).extension('demo');
  expect(newDocument.readSession()).toEqual({});
  expect(newDocument.readPreferences()).toEqual({ mode: 'textured' });
});

test('validates stored settings and uses in-memory state when storage is unavailable', async () => {
  const blocked = () => { throw new Error('Storage blocked'); };
  vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked });
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
  const { openWorkingSession, readCamera, readMapSettings } = await import('./working-session');
  const session = openWorkingSession(sourceId);
  session.write({ map: { seed: -1, width: 9999, height: 0 }, camera: { zoom: 65, center: { x: 2, y: 3 } } });
  expect(readMapSettings(session.read(), fallback, 2)).toBe(fallback);
  expect(readCamera(session.read(), 'camera')).toBeNull();
  session.write({ map: { seed: 123, width: 400, height: 1 }, camera: { zoom: 2, center: { x: -19.5, y: 5.5 } } });
  expect(readMapSettings(session.read(), fallback, 2)).toEqual({ seed: 123, width: 400, height: 1 });
  expect(readCamera(session.read(), 'camera')).toEqual({ zoom: 2, center: { x: -19.5, y: 5.5 } });
  session.extension('demo').writePreferences({ mode: 'flat' });
  expect(session.extension('demo').readPreferences()).toEqual({ mode: 'flat' });
});

test('shares extension session settings before any document opens and preserves explicit empty values', async () => {
  const { openExtensionSession, openWorkingSession, preferRecovery } = await import('./working-session');
  openWorkingSession(sourceId).extension('demo').writeSession({ selection: 'legacy.xml' });
  preferRecovery(sourceId);
  const extension = openExtensionSession('demo');
  expect(extension.readSession()).toEqual({});
  expect(extension.readPreviousDocument()).toEqual({ selection: 'legacy.xml' });
  extension.writeSession({ selection: '' });
  openWorkingSession(copyId).extension('demo').writeSession({ selection: 'document.xml' });
  preferRecovery(copyId);

  vi.resetModules();
  const reloaded = await import('./working-session');
  expect(reloaded.openExtensionSession('demo').readSession()).toEqual({ selection: '' });
  expect(reloaded.openExtensionSession('demo').readPreviousDocument()).toEqual({ selection: 'document.xml' });
  expect(reloaded.openExtensionSession('other').readSession()).toEqual({});
  expect(reloaded.openWorkingSession(unrelatedId).extension('demo').readSession()).toEqual({});
});

test('accepts the old index pointer and ignores malformed tab state', async () => {
  vi.stubGlobal('sessionStorage', storage({ [tabStorageKey]: sourceId }));
  const legacy = await import('./working-session');
  expect(legacy.recoveryPreference()).toBe(sourceId);
  vi.resetModules();
  vi.stubGlobal('sessionStorage', storage({ [tabStorageKey]: '{malformed' }));
  const malformed = await import('./working-session');
  expect(malformed.recoveryPreference()).toBeUndefined();
  expect(malformed.openWorkingSession(copyId, sourceId).read()).toEqual({});
});
