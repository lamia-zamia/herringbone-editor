import type { Diagnostic } from '../core/diagnostic';
import type { RgbaImage } from '../core/rgba-image';
import type { Tile } from '../core/tileset';
import type { EditorExtension, ExtensionInstance, ExtensionTile, ExtensionTileset, JsonValue, OverlayMark } from '../extension-api/editor-extension';
import { type Artwork } from './artwork';

export interface SavedExtensionData {
  readonly version: number;
  readonly data: JsonValue;
}

export type ExtensionData = Readonly<Record<string, SavedExtensionData>>;
export type ExtensionState = ReadonlyMap<string, ExtensionInstance>;

export const extensionKey = (extension: EditorExtension, part: { readonly id: string }) => extension.id + ':' + part.id;

export function withStatelessExtensions(extensions: readonly EditorExtension[], state: ExtensionState): ExtensionState {
  const missing = extensions.filter(({ id, projectState }) => !projectState && !state.has(id));
  if (!missing.length) return state;
  const resolved = new Map(state);
  for (const extension of missing) resolved.set(extension.id, extension.initialize());
  return resolved;
}

export function createTileSelector() {
  const cache = new WeakMap<Tile, WeakMap<RgbaImage, Tile>>();
  return (artwork: Artwork, tile: Tile): Tile => {
    const pixels = artwork.get(tile.id);
    if (!pixels || pixels === tile.pixels) return tile;
    let versions = cache.get(tile);
    if (!versions) {
      versions = new WeakMap();
      cache.set(tile, versions);
    }
    const previous = versions.get(pixels);
    if (previous) return previous;
    const current = { ...tile, pixels };
    versions.set(pixels, current);
    return current;
  };
}

export function errorText(error: unknown): string {
  try {
    return String(error);
  } catch {
    return 'No error message was available.';
  }
}

export const extensionFailure = (extension: EditorExtension, part: string, severity: Diagnostic['severity'], error: unknown): Diagnostic =>
  ({ severity, code: 'extension.failed', message: 'Extension ' + extension.id + ' ' + part + ' failed. ' + errorText(error) });

export function validateWithExtensions(extensions: readonly EditorExtension[], tileset: ExtensionTileset, state: ExtensionState): Diagnostic[] {
  return extensions.flatMap((extension) => {
    const validate = state.get(extension.id)?.validate;
    if (!validate) return [];
    try {
      const diagnostics = [...validate(tileset)];
      if (diagnostics.some(({ severity, code, message }) => (severity !== 'error' && severity !== 'warning' && severity !== 'info')
        || typeof code !== 'string' || typeof message !== 'string')) {
        throw new TypeError('The validator must return diagnostics with a severity, code and message.');
      }
      return diagnostics;
    } catch (error) {
      return [extensionFailure(extension, 'validator', 'error', error)];
    }
  });
}

type MarkTile = (tile: ExtensionTile, limit: number) => readonly OverlayMark[];
type MarkResult = { readonly marks: readonly OverlayMark[]; readonly limited: boolean } | { readonly diagnostic: Diagnostic };

const MAX_MARKS_PER_TILE_OVERLAY = 16_384;
const MAX_COLLECTED_OVERLAY_MARKS = 65_536;

export function createOverlaySelector() {
  let cache = new WeakMap<MarkTile, WeakMap<ExtensionTile, MarkResult>>();
  let cachedMarkCount = 0;
  let revision = 0;
  return (extensions: readonly EditorExtension[], hidden: ReadonlySet<string>, tiles: readonly Tile[], state: ExtensionState, nextRevision = 0) => {
    if (nextRevision !== revision) {
      revision = nextRevision;
      cache = new WeakMap();
      cachedMarkCount = 0;
    }
    const marks = new Map<string, OverlayMark[]>();
    const diagnostics: Diagnostic[] = [];
    let markCount = 0;
    let limited = false;
    extensionLoop: for (const extension of extensions) {
      const instance = state.get(extension.id);
      if (!instance) continue;
      for (const overlay of extension.overlays) {
        const markTile = instance.overlays.get(overlay.id);
        if (!markTile || hidden.has(extensionKey(extension, overlay))) continue;
        let cached = cache.get(markTile);
        if (!cached) {
          cached = new WeakMap();
          cache.set(markTile, cached);
        }
        let failed = false;
        for (const tile of tiles) {
          let result = cached.get(tile);
          if (!result) {
            try {
              const supplied = markTile(tile, MAX_MARKS_PER_TILE_OVERLAY + 1);
              const retained = supplied.slice(0, MAX_MARKS_PER_TILE_OVERLAY);
              for (const { colour, rect } of retained) {
                if (typeof colour !== 'string' || !Number.isFinite(rect.x) || !Number.isFinite(rect.y)
                  || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
                  throw new TypeError('Marks must have a colour and a finite rectangle with positive dimensions.');
                }
              }
              result = { marks: retained, limited: supplied.length > retained.length };
            } catch (error) {
              result = { diagnostic: extensionFailure(extension, 'overlay "' + overlay.label + '"', 'warning', error) };
            }
            const added = 'marks' in result ? result.marks.length : 0;
            // Undo can keep old tile versions alive. Bound their cached mark arrays too.
            if (cachedMarkCount + added > 2 * MAX_COLLECTED_OVERLAY_MARKS) {
              cached = new WeakMap();
              cache = new WeakMap([[markTile, cached]]);
              cachedMarkCount = 0;
            }
            cached.set(tile, result);
            cachedMarkCount += added;
          }
          if ('diagnostic' in result) {
            if (!failed) diagnostics.push(result.diagnostic);
            failed = true;
            continue;
          }
          limited ||= result.limited;
          const retainedCount = Math.min(result.marks.length, MAX_COLLECTED_OVERLAY_MARKS - markCount);
          if (retainedCount > 0) {
            let tileMarks = marks.get(tile.id);
            if (!tileMarks) {
              tileMarks = [];
              marks.set(tile.id, tileMarks);
            }
            let remaining = retainedCount;
            for (const mark of result.marks) {
              if (remaining-- === 0) break;
              tileMarks.push(mark);
            }
            markCount += retainedCount;
          }
          if (retainedCount < result.marks.length) {
            limited = true;
            break extensionLoop;
          }
        }
      }
    }
    return { marks, diagnostics, limited };
  };
}

export function readExtensionData(extensions: readonly EditorExtension[], saved: ExtensionData)
  : { state: ExtensionState; unknown: ExtensionData; diagnostics: Diagnostic[] } {
  const state = new Map<string, ExtensionInstance>();
  const unknown = new Map(Object.entries(saved));
  for (const extension of extensions) {
    const { id, projectState } = extension;
    const entry = unknown.get(id);
    if (!entry || !projectState) {
      state.set(id, extension.initialize());
      continue;
    }
    if (entry.version > projectState.version) {
      throw new Error('Project data for extension ' + id + ' is version ' + entry.version + '. This editor reads up to version ' + projectState.version + '.');
    }
    try {
      state.set(id, projectState.read(entry.data, entry.version));
      unknown.delete(id);
    } catch (error) {
      throw new Error('Project data for extension ' + id + ' is unreadable. ' + errorText(error), { cause: error });
    }
  }
  const diagnostics = Array.from(unknown.keys(), (id): Diagnostic => ({
    severity: 'info',
    code: 'project.unknown-extension',
    message: 'This editor preserves the unhandled project data for extension ' + id + '.',
  }));
  return { state, unknown: Object.fromEntries(unknown), diagnostics };
}

export function copyJsonValue(value: unknown): JsonValue {
  const ancestors = new Set<object>();
  let remainingNodes = 1_000_000;
  const invalid = () => new TypeError('Expected plain JSON data within the extension data limits.');

  function copy(current: unknown, depth: number): JsonValue {
    if (--remainingNodes < 0 || depth > 256) throw invalid();
    if (current === null || typeof current === 'boolean' || typeof current === 'string'
      || (typeof current === 'number' && Number.isFinite(current) && !Object.is(current, -0))) return current;
    if (typeof current !== 'object' || ancestors.has(current)) throw invalid();
    const prototype: unknown = Object.getPrototypeOf(current);
    const array = Array.isArray(current);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw invalid();
    if (array && current.length > remainingNodes) throw invalid();

    ancestors.add(current);
    try {
      const keys = Reflect.ownKeys(current);
      if (array && keys.length !== current.length + 1) throw invalid();
      const entries: [string, JsonValue][] = [];
      for (const key of keys) {
        if (array && key === 'length') continue;
        if (typeof key !== 'string' || (array && key !== String(entries.length))) throw invalid();
        const property = Object.getOwnPropertyDescriptor(current, key);
        if (!property?.enumerable || !Object.hasOwn(property, 'value')) throw invalid();
        entries.push([key, copy(property.value, depth + 1)]);
      }
      return array ? entries.map(([, item]) => item) : Object.fromEntries(entries);
    } finally {
      ancestors.delete(current);
    }
  }
  return copy(value, 0);
}

export function writeExtensionData(extensions: readonly EditorExtension[], state: ExtensionState, unknown: ExtensionData)
  : { data: ExtensionData | null; diagnostics: Diagnostic[] } {
  const entries = new Map(Object.entries(unknown));
  const diagnostics: Diagnostic[] = [];
  for (const extension of extensions) {
    const { id, projectState } = extension;
    if (!projectState) continue;
    try {
      const write = state.get(id)?.write;
      if (!write) throw new Error('Project state is missing.');
      entries.set(id, { version: projectState.version, data: copyJsonValue(write()) });
    } catch (error) {
      diagnostics.push(extensionFailure(extension, 'writer', 'error', error));
    }
  }
  return { data: diagnostics.length ? null : Object.fromEntries(entries), diagnostics };
}
