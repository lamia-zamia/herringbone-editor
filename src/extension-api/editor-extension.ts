import type { Diagnostic } from '../core/diagnostic';
import type { Rect } from '../core/rgba-image';
import type { Tile, TilesetConfig } from '../core/tileset';

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export interface EditorMenu {
  readonly id: string;
  readonly label: string;
  readonly actions: readonly {
    readonly label: string;
    readonly run: () => void | Promise<void>;
  }[];
}

export interface ProjectStateCodec<State> {
  readonly version: number;
  readonly initial: State;
  readonly read: (data: JsonValue, version: number) => State;
  readonly write: (state: State) => JsonValue;
  readonly estimateBytes: (state: State) => number;
}

export interface ExtensionTile extends Omit<Tile, 'pixels'> {
  readonly pixels: {
    readonly width: number;
    readonly height: number;
    readonly pixels: ArrayLike<number> & Iterable<number>;
  };
}

export interface ToolTarget {
  readonly tile: ExtensionTile;
  readonly x: number;
  readonly y: number;
}

interface ExtensionPart {
  readonly id: string;
  readonly label: string;
}

export interface OverlayMark {
  readonly rect: Rect;
  readonly colour: string;
}

export interface ExtensionTileset {
  readonly config: TilesetConfig;
  readonly tiles: readonly ExtensionTile[];
}

interface ExtensionCallbacks<State> {
  readonly id: string;
  readonly tools?: readonly (ExtensionPart & {
    readonly click: (target: ToolTarget, state: State) => State | undefined;
  })[];
  readonly overlays?: readonly (ExtensionPart & {
    readonly marks: (tile: ExtensionTile, state: State) => readonly OverlayMark[];
  })[];
  readonly validate?: (tileset: ExtensionTileset, state: State) => readonly Diagnostic[];
}

type StatefulDefinition<State> = ExtensionCallbacks<State> & { readonly projectState: ProjectStateCodec<State> };
type StatelessDefinition = ExtensionCallbacks<undefined> & { readonly projectState?: never };

export interface ExtensionInstance {
  readonly stateBytes: number;
  readonly tools: ReadonlyMap<string, (target: ToolTarget) => ExtensionInstance | undefined>;
  readonly overlays: ReadonlyMap<string, (tile: ExtensionTile) => readonly OverlayMark[]>;
  readonly validate?: (tileset: ExtensionTileset) => readonly Diagnostic[];
  readonly write?: () => JsonValue;
}

export interface EditorExtension {
  readonly id: string;
  readonly tools: readonly ExtensionPart[];
  readonly overlays: readonly ExtensionPart[];
  readonly initialize: () => ExtensionInstance;
  readonly projectState?: {
    readonly version: number;
    readonly read: (data: JsonValue, version: number) => ExtensionInstance;
  };
}

function checkPartIds(parts: readonly { readonly id: string }[], name: string): void {
  const ids = new Set<string>();
  for (const { id } of parts) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid ' + name + ' ID "' + id + '".');
    if (ids.has(id)) throw new Error('Duplicate ' + name + ' ID "' + id + '". IDs must be unique.');
    ids.add(id);
  }
}

export function checkExtensionIds(extensions: readonly EditorExtension[]): void {
  checkPartIds(extensions, 'extension');
}

export function checkMenus(menus: readonly EditorMenu[]): void {
  checkPartIds(menus, 'menu');
  for (const { id, actions } of menus) {
    const labels = new Set<string>();
    for (const { label } of actions) {
      if (labels.has(label)) throw new Error('Duplicate action label "' + label + '" in menu "' + id + '".');
      labels.add(label);
    }
  }
}

function register<State>(definition: ExtensionCallbacks<State>, initial: State, codec?: ProjectStateCodec<State>): EditorExtension {
  const { id, tools = [], overlays = [], validate } = definition;
  checkPartIds([{ id }], 'extension');
  checkPartIds(tools, 'tool in extension ' + id);
  checkPartIds(overlays, 'overlay in extension ' + id);
  if (codec && (!Number.isSafeInteger(codec.version) || codec.version < 1)) {
    throw new Error('Extension ' + id + ' must have a positive integer project state version.');
  }
  if (codec && typeof codec.estimateBytes !== 'function') {
    throw new TypeError('Extension ' + id + ' must provide a project state size estimate.');
  }

  // The closures keep each extension's State paired with its callbacks in a heterogeneous list.
  function bind(state: State): ExtensionInstance {
    const stateBytes = codec ? codec.estimateBytes(state) : 0;
    if (!Number.isSafeInteger(stateBytes) || stateBytes < 0) {
      throw new TypeError('Extension ' + id + ' must estimate its state size as a nonnegative integer.');
    }
    return {
      stateBytes,
      tools: new Map(tools.map(({ id, click }) => [id, (target) => {
        const next = click(target, state);
        return codec && next !== undefined && !Object.is(next, state) ? bind(next) : undefined;
      }])),
      overlays: new Map(overlays.map(({ id, marks }) => [id, (tile) => marks(tile, state)])),
      validate: validate && ((tileset) => validate(tileset, state)),
      write: codec && (() => codec.write(state)),
    };
  }

  return {
    id,
    tools: tools.map(({ id, label }) => ({ id, label })),
    overlays: overlays.map(({ id, label }) => ({ id, label })),
    initialize: () => bind(initial),
    projectState: codec && { version: codec.version, read: (data, version) => bind(codec.read(data, version)) },
  };
}

export function defineExtension<State>(definition: StatefulDefinition<State>): EditorExtension;
export function defineExtension(definition: StatelessDefinition): EditorExtension;
export function defineExtension<State>(definition: StatefulDefinition<State> | StatelessDefinition): EditorExtension {
  return definition.projectState
    ? register(definition, definition.projectState.initial, definition.projectState)
    : register(definition, undefined);
}
