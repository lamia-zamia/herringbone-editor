import type { Tile, TilesetConfig } from '../core/tileset';
import { openDraft, rebuildAtlas, sameAtlasConfig, type AtlasDraft } from '../format-stb/atlas-draft';
import type { RgbaImage } from '../core/rgba-image';
import type { ExtensionInstance, PixelToolStroke } from '../extension-api/editor-extension';
import { mapStrokePixels, paintPixels, tileArtwork, transformPixels, type Artwork, type PixelPoint, type TileSelection } from './artwork';
import type { ExtensionData, ExtensionState } from './extension-host';
import type { MapSettings } from './map-settings';

export interface DocumentVersion {
  readonly draft: AtlasDraft;
  readonly artwork: Artwork;
  readonly extensionState: ExtensionState;
  readonly mapSettings: MapSettings;
  readonly revision: number;
}

export interface DocumentSession {
  readonly id: string;
  readonly fileName: string;
  readonly unknownExtensionData: ExtensionData;
  readonly untouchedRecovery: boolean;
  readonly savedRevision: number | null;
  readonly nextTileId: number;
  readonly current: DocumentVersion;
}

interface HistoryEntry {
  readonly before: DocumentVersion;
  readonly after: DocumentVersion;
  readonly bytes: number;
}

interface PaintStroke {
  readonly kind: 'paint';
  readonly tile: Tile;
  readonly colour: number;
  readonly last: PixelPoint | null;
  readonly before: DocumentVersion;
}

interface TransformStroke {
  readonly kind: 'transform';
  readonly operation: PixelToolStroke;
  readonly visits: ReadonlyMap<string, Uint8Array>;
  readonly selection: TileSelection | null;
  readonly before: DocumentVersion;
}

type Stroke = PaintStroke | TransformStroke;
type StrokeTargets = ReadonlyMap<Tile, readonly PixelPoint[]>;

interface DocumentState {
  readonly session: DocumentSession | null;
  readonly nextRevision: number;
  readonly selection: TileSelection | null;
  readonly stroke: Stroke | null;
  readonly undo: readonly HistoryEntry[];
  readonly redo: readonly HistoryEntry[];
  readonly historyBytes: number;
}

export type DocumentAction =
  | { readonly type: 'open'; readonly session: DocumentSession }
  | { readonly type: 'saved'; readonly id: string; readonly revision: number }
  | { readonly type: 'pencil' | 'fill'; readonly tile: Tile; readonly point: PixelPoint; readonly colour: number }
  | { readonly type: 'drag'; readonly point: PixelPoint | null }
  | { readonly type: 'transform-start'; readonly targets: StrokeTargets; readonly operation: PixelToolStroke }
  | { readonly type: 'transform-drag'; readonly targets: StrokeTargets }
  | { readonly type: 'select'; readonly selection: TileSelection | null }
  | { readonly type: 'transform-selection'; readonly transform: (rgba: number) => number }
  | { readonly type: 'update-tile'; readonly tile: Pick<Tile, 'id' | 'labels' | 'variantX' | 'variantY'> }
  | { readonly type: 'swap-artwork'; readonly first: Tile; readonly second: Tile }
  | { readonly type: 'remove-tile'; readonly id: string }
  | { readonly type: 'config'; readonly config: TilesetConfig }
  | { readonly type: 'guides'; readonly guides: boolean }
  | { readonly type: 'extension-state'; readonly extensionId: string; readonly state: ExtensionInstance }
  | { readonly type: 'finish' | 'checkpoint' | 'undo' | 'redo' | 'rebuild' };

export const EMPTY_ARTWORK: Artwork = new Map();
const HISTORY_BUDGET = 96 * 1024 * 1024;
const HISTORY_COMMANDS = 256;

export const initialDocument: DocumentState = {
  session: null, nextRevision: 1, selection: null, stroke: null, undo: [], redo: [], historyBytes: 0,
};

export const isDirty = (session: DocumentSession) => session.current.revision !== session.savedRevision;

function baseBuffers({ sourceAtlas, tiles }: AtlasDraft['base']): ReadonlySet<ArrayBufferLike> {
  return new Set([sourceAtlas.pixels.buffer, ...tiles.map(({ pixels }) => pixels.pixels.buffer)]);
}

function historyCost(before: DocumentVersion, after: DocumentVersion): number {
  let bytes = 512;
  if (before.draft.base !== after.draft.base) {
    const previous = baseBuffers(before.draft.base);
    const next = baseBuffers(after.draft.base);
    for (const buffer of previous) if (!next.has(buffer)) bytes += buffer.byteLength;
    for (const buffer of next) if (!previous.has(buffer)) bytes += buffer.byteLength;
    bytes += 192 * (before.draft.base.tiles.length + after.draft.base.tiles.length);
  }
  if (before.draft.tiles !== after.draft.tiles) {
    bytes += 16 * (before.draft.tiles.length + after.draft.tiles.length);
  }
  if (before.artwork !== after.artwork) {
    bytes += 48 * (before.artwork.size + after.artwork.size);
    const buffers = new Set<ArrayBufferLike>();
    for (const [id, image] of before.artwork) {
      if (after.artwork.get(id) !== image) buffers.add(image.pixels.buffer);
    }
    for (const [id, image] of after.artwork) {
      if (before.artwork.get(id) !== image) buffers.add(image.pixels.buffer);
    }
    for (const buffer of buffers) bytes += buffer.byteLength;
  }
  if (before.extensionState !== after.extensionState) {
    for (const [id, instance] of before.extensionState) {
      if (after.extensionState.get(id) !== instance) bytes += instance.stateBytes;
    }
    for (const [id, instance] of after.extensionState) {
      if (before.extensionState.get(id) !== instance) bytes += instance.stateBytes;
    }
  }
  return bytes;
}

function record(state: DocumentState, before: DocumentVersion, after: DocumentVersion, budget: number): DocumentState {
  const bytes = historyCost(before, after);
  if (bytes > budget) {
    if (before.extensionState !== after.extensionState) {
      throw new RangeError('This extension edit exceeds the undo history budget.');
    }
    return { ...state, undo: [], redo: [], historyBytes: 0 };
  }
  const undo = [...state.undo, { before, after, bytes }];
  let total = state.historyBytes - state.redo.reduce((sum, entry) => sum + entry.bytes, 0) + bytes;
  while (undo.length && (total > budget || undo.length > HISTORY_COMMANDS)) {
    const oldest = undo.shift();
    if (oldest) total -= oldest.bytes;
  }
  return { ...state, undo, redo: [], historyBytes: total };
}

function finish(state: DocumentState, budget: number, continueStroke = false): DocumentState {
  const { stroke, session } = state;
  if (!session || !stroke) return state;
  if (continueStroke && stroke.kind === 'transform') return state;
  const next = { ...state, stroke: continueStroke ? { ...stroke, before: session.current } : null };
  return stroke.before === session.current ? next : record(next, stroke.before, session.current, budget);
}

function editPixels(state: DocumentState, session: DocumentSession, stroke: PaintStroke, point: PixelPoint, fill: boolean): DocumentState {
  const { tile, last, colour } = stroke;
  const { current } = session;
  const image = tileArtwork(current.artwork, tile);
  const selection = state.selection?.tileId === tile.id ? state.selection.rect : null;
  const edited = paintPixels(image, point, colour, selection, last, fill);
  const nextStroke = { ...stroke, last: point };
  if (edited === image) return { ...state, stroke: nextStroke };
  return {
    ...state,
    session: { ...session, untouchedRecovery: false,
      current: { ...current, artwork: new Map(current.artwork).set(tile.id, edited), revision: state.nextRevision } },
    stroke: nextStroke,
    nextRevision: state.nextRevision + 1,
  };
}

function transformStroke(state: DocumentState, session: DocumentSession, stroke: TransformStroke,
  targets: StrokeTargets): DocumentState {
  const { current } = session;
  let artwork: Map<string, RgbaImage> | undefined;
  let visits: Map<string, Uint8Array> | undefined;
  for (const [tile, points] of targets) {
    const image = tileArtwork(artwork ?? current.artwork, tile);
    const previousVisits = (visits ?? stroke.visits).get(tile.id);
    const selection = stroke.selection?.tileId === tile.id ? stroke.selection.rect : null;
    const result = mapStrokePixels(image, points, selection, stroke.operation, previousVisits);
    if (result.visits && result.visits !== previousVisits) (visits ??= new Map(stroke.visits)).set(tile.id, result.visits);
    if (result.image !== image) (artwork ??= new Map(current.artwork)).set(tile.id, result.image);
  }
  const nextStroke = visits ? { ...stroke, visits } : stroke;
  if (!artwork) return state.stroke === nextStroke ? state : { ...state, stroke: nextStroke };
  return {
    ...state,
    session: { ...session, untouchedRecovery: false, current: { ...current, artwork, revision: state.nextRevision } },
    stroke: nextStroke,
    nextRevision: state.nextRevision + 1,
  };
}

function moveHistory(state: DocumentState, operation: 'undo' | 'redo'): DocumentState {
  const { session } = state;
  const entries = state[operation];
  const entry = entries.at(-1);
  if (!session || !entry) return state;
  const opposite = operation === 'undo' ? 'redo' : 'undo';
  const current = operation === 'undo' ? entry.before : entry.after;
  return {
    ...state,
    session: { ...session, current },
    selection: current.draft.base === session.current.draft.base
      && (!state.selection || current.draft.tiles.some(({ id }) => id === state.selection?.tileId)) ? state.selection : null,
    [operation]: entries.slice(0, -1),
    [opposite]: [...state[opposite], entry],
  };
}

function changeDocument(
  state: DocumentState, session: DocumentSession, change: Partial<DocumentVersion>, budget: number, clearSelection = false,
): DocumentState {
  const current = finish(state, budget);
  const before = session.current;
  const after = { ...before, ...change, revision: current.nextRevision };
  return record({
    ...current,
    session: { ...session, current: after, untouchedRecovery: false,
      nextTileId: Math.max(session.nextTileId, after.draft.base.nextTileId ?? 0) },
    selection: clearSelection ? null : current.selection,
    nextRevision: current.nextRevision + 1,
  }, before, after, budget);
}

export function documentReducer(state: DocumentState, action: DocumentAction, budget = HISTORY_BUDGET): DocumentState {
  if (action.type === 'open') return { ...initialDocument, session: action.session };
  if (action.type === 'select') return state.selection === action.selection ? state : { ...state, selection: action.selection };
  const { session } = state;
  if (!session) return state;
  const { current } = session;
  const { draft, artwork, extensionState } = current;

  switch (action.type) {
    case 'saved':
      return session.id !== action.id || session.savedRevision === action.revision ? state
        : { ...state, session: { ...session, savedRevision: action.revision, untouchedRecovery: false } };
    case 'pencil':
    case 'fill': {
      const { tile, point, colour } = action;
      const settled = finish(state, budget);
      const edited = editPixels(settled, session, { kind: 'paint', tile, last: null, colour, before: current },
        point, action.type === 'fill');
      return action.type === 'fill' ? finish(edited, budget) : edited;
    }
    case 'drag': {
      const { stroke } = state;
      const { point } = action;
      if (stroke?.kind !== 'paint' || (stroke.last?.x === point?.x && stroke.last?.y === point?.y)) return state;
      return point ? editPixels(state, session, stroke, point, false) : { ...state, stroke: { ...stroke, last: null } };
    }
    case 'transform-start':
      return transformStroke(finish(state, budget), session, {
        kind: 'transform', before: current, operation: action.operation, visits: new Map(), selection: state.selection,
      }, action.targets);
    case 'transform-drag':
      return state.stroke?.kind === 'transform' ? transformStroke(state, session, state.stroke, action.targets) : state;
    case 'finish':
    case 'checkpoint':
      return finish(state, budget, action.type === 'checkpoint');
    case 'undo':
    case 'redo':
      return moveHistory(finish(state, budget), action.type);
    case 'transform-selection': {
      const selection = state.selection;
      const tile = selection && draft.tiles.find(({ id }) => id === selection.tileId);
      if (!selection || !tile) return state;
      const image = tileArtwork(artwork, tile);
      const edited = transformPixels(image, selection.rect, action.transform);
      return edited === image ? state : changeDocument(state, session, { artwork: new Map(artwork).set(tile.id, edited) }, budget);
    }
    case 'update-tile': {
      const { id, labels, variantX, variantY } = action.tile;
      const previous = draft.tiles.find((tile) => tile.id === id);
      if (!previous || (previous.variantX === variantX && previous.variantY === variantY
        && previous.labels.every((label, index) => labels[index] === label))) return state;
      const tiles = draft.tiles.map((tile) => tile === previous ? { ...tile, labels, variantX, variantY } : tile);
      return changeDocument(state, session, { draft: { ...draft, tiles } }, budget);
    }
    case 'swap-artwork': {
      const { first, second } = action;
      if (first.orientation !== second.orientation) return state;
      const firstImage = tileArtwork(artwork, first);
      const secondImage = tileArtwork(artwork, second);
      if (firstImage === secondImage) return state;
      return changeDocument(state, session, { artwork: new Map(artwork).set(first.id, secondImage).set(second.id, firstImage) }, budget);
    }
    case 'remove-tile': {
      const tiles = draft.tiles.filter(({ id }) => id !== action.id);
      return tiles.length === draft.tiles.length ? state : changeDocument(state, session, { draft: { ...draft, tiles } }, budget, true);
    }
    case 'config':
      return sameAtlasConfig(draft.config, action.config) ? state
        : changeDocument(state, session, { draft: { ...draft, config: action.config } }, budget);
    case 'guides':
      return draft.guides === action.guides ? state
        : changeDocument(state, session, { draft: { ...draft, guides: action.guides } }, budget);
    case 'extension-state':
      return changeDocument(state, session, { extensionState: new Map(extensionState).set(action.extensionId, action.state) }, budget);
    case 'rebuild': {
      const base = rebuildAtlas({ ...draft, base: { ...draft.base, nextTileId: session.nextTileId } }, artwork, true);
      return changeDocument(state, session, { draft: openDraft(base, draft.guides), artwork: EMPTY_ARTWORK }, budget, true);
    }
  }
}

export function createDocumentStore(historyBudget = HISTORY_BUDGET) {
  let state = initialDocument;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(action: DocumentAction, confirmHistoryReset?: () => boolean) {
      const next = documentReducer(state, action, historyBudget);
      if (next !== state) {
        if (action.type === 'rebuild' && next.undo.length === 0 && !confirmHistoryReset?.()) return state;
        state = next;
        for (const listener of listeners) listener();
      }
      return state;
    },
  };
}

export type DocumentStore = ReturnType<typeof createDocumentStore>;
