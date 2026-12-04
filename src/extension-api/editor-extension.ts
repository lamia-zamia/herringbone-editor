// eslint-disable-next-line no-restricted-imports -- The optional UI panel uses a type-only React contract.
import type { ComponentType, ReactNode } from 'react';
import type { Diagnostic } from '../core/diagnostic';
import type { Placement } from '../core/placement';
import type { Rect, RgbaImage } from '../core/rgba-image';
import type { Tile, Tileset, TilesetConfig } from '../core/tileset';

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

export interface PixelInspectionTarget extends ToolTarget {
  readonly rgba: number;
}

export interface PixelInspectionField {
  readonly label: string;
  readonly value: string;
}

export type PaintColourTarget = 'foreground' | 'secondary';

export interface ExtensionUiSettings {
  readonly readPreferences: () => Readonly<Record<string, unknown>>;
  readonly writePreferences: (patch: Readonly<Record<string, JsonValue>>) => void;
  readonly readSession: () => Readonly<Record<string, unknown>>;
  readonly writeSession: (patch: Readonly<Record<string, JsonValue>>) => void;
  readonly documentId: string;
}

export interface ExtensionSessionSettings extends Omit<ExtensionUiSettings, 'documentId'> {
  readonly readPreviousDocument: () => Readonly<Record<string, unknown>>;
}

export interface ArtworkPanelProps {
  readonly fileName: string;
  readonly settings: ExtensionUiSettings;
  readonly contextRevision: number;
  readonly foreground: number;
  readonly secondary: number;
  readonly recentColours: readonly number[];
  readonly setPaintColour: (target: PaintColourTarget, rgba: number) => void;
}

export interface PaintColourPickerProps {
  readonly target: PaintColourTarget;
  readonly foreground: number;
  readonly secondary: number;
  readonly recentColours: readonly number[];
  readonly settings: ExtensionUiSettings;
  readonly readSelectedTile: () => ExtensionTile | undefined;
  readonly readTiles: () => readonly ExtensionTile[];
  readonly selection?: Rect;
  readonly setColour: (target: PaintColourTarget, rgba: number) => void;
}

export interface ArtworkPreviewChange {
  readonly tileId: string;
  readonly pixels: ExtensionTile['pixels'];
  readonly bounds: Rect;
  readonly placements: readonly {
    readonly rect: Rect;
    readonly sourceX: number;
    readonly sourceY: number;
  }[];
}

export interface ArtworkPreviewSource {
  readonly payloadAreas?: readonly Rect[];
  readonly width: number;
  readonly height: number;
  readonly layoutVersion?: symbol;
  readonly isolatedAreas?: readonly Rect[];
  readonly readPixels: () => RgbaImage;
  readonly readRegion?: (bounds: Rect) => RgbaImage;
  readonly changesSince?: (previous: ArtworkPreviewSource) => readonly ArtworkPreviewChange[] | undefined;
}

export interface ArtworkPreviewLayer {
  readonly id?: string;
  readonly opacity?: number;
  readonly image: RgbaImage;
  readonly bounds: Rect;
  readonly inspectPixel?: (point: { readonly x: number; readonly y: number }) => readonly PixelInspectionField[];
}

export interface ArtworkPreviewPlacementLayout {
  readonly width: number;
  readonly height: number;
  readonly placements: readonly Placement[] | 'atlas';
  readonly offsetY?: number;
}

export interface ArtworkPreviewDisplay {
  readonly layers?: readonly ArtworkPreviewLayer[];
  readonly annotations?: ReactNode;
  readonly sourceLayout?: ArtworkPreviewPlacementLayout;
  readonly generationControls?: ReactNode;
  readonly readOnly?: boolean;
  readonly keepSource?: boolean;
  readonly blendWithSource?: boolean;
  readonly canvasControls?: ReactNode;
  readonly status?: ReactNode;
  readonly centerOn?: { readonly x: number; readonly y: number };
}

export type ArtworkWorkspace = 'atlas' | 'map' | 'seams' | 'extension';

export interface WorkspaceControlsProps {
  readonly fileName: string;
  readonly workspace: ArtworkWorkspace;
  readonly active: boolean;
  readonly settings: ExtensionSessionSettings;
  readonly contextRevision: number;
  readonly controlsTarget: HTMLElement | null;
  readonly children: ReactNode;
}

export interface ArtworkPreviewProps {
  readonly foreground: number;
  readonly workspace: ArtworkWorkspace;
  readonly seed?: number;
  readonly source: ArtworkPreviewSource | null;
  readonly atlasSource?: ArtworkPreviewSource;
  readonly readAtlasTiles?: () => Pick<Tileset, 'config' | 'tiles'>;
  readonly fileName: string;
  readonly visibleRegion: Rect | null;
  readonly zoom: number;
  readonly strokeActive: boolean;
  readonly readBrushPoint: () => { readonly x: number; readonly y: number } | undefined;
  readonly contextRevision: number;
  readonly children: (display?: ArtworkPreviewDisplay) => ReactNode;
}

interface ExtensionPart {
  readonly id: string;
  readonly label: string;
}

export interface PixelToolStroke {
  readonly apply: (rgba: number) => number;
  readonly connectedRegion?: (rgba: number, seed: number) => boolean;
  readonly repeatInterval?: number;
}

export interface PixelToolSettingsProps extends Pick<PaintColourPickerProps, 'settings' | 'selection' | 'readSelectedTile'> {
  readonly transformSelection: (transform: (rgba: number) => number) => void;
}

export interface PixelTool extends ExtensionPart {
  readonly icon: ReactNode;
  readonly tooltip: string;
  readonly settings?: ComponentType<PixelToolSettingsProps>;
  readonly begin: (settings: ExtensionUiSettings, button: 'primary' | 'secondary') => PixelToolStroke;
}

interface OverlayPart extends ExtensionPart {
  readonly initiallyVisible?: boolean;
}

export interface OverlayMark {
  readonly rect: Rect;
  readonly colour: string;
  readonly fill?: boolean;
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
  readonly pixelTools?: readonly PixelTool[];
  readonly artworkPanel?: ComponentType<ArtworkPanelProps>;
  readonly paintColourPicker?: ComponentType<PaintColourPickerProps>;
  readonly artworkPreview?: ComponentType<ArtworkPreviewProps>;
  readonly workspaceControls?: ComponentType<WorkspaceControlsProps>;
  readonly workspaceLabel?: string;
  readonly onSession?: (settings: ExtensionSessionSettings) => void;
  readonly onWorkingSession?: (settings: ExtensionUiSettings) => void;
  readonly inspectPixel?: (target: PixelInspectionTarget, state: State) => readonly PixelInspectionField[];
  readonly overlays?: readonly (OverlayPart & {
    readonly marks: (tile: ExtensionTile, state: State, limit: number) => readonly OverlayMark[];
  })[];
  readonly validate?: (tileset: ExtensionTileset, state: State) => readonly Diagnostic[];
}

type StatefulDefinition<State> = ExtensionCallbacks<State> & { readonly projectState: ProjectStateCodec<State> };
type StatelessDefinition = ExtensionCallbacks<undefined> & { readonly projectState?: never };

export interface ExtensionInstance {
  readonly stateBytes: number;
  readonly tools: ReadonlyMap<string, (target: ToolTarget) => ExtensionInstance | undefined>;
  readonly overlays: ReadonlyMap<string, (tile: ExtensionTile, limit: number) => readonly OverlayMark[]>;
  readonly inspectPixel?: (target: PixelInspectionTarget) => readonly PixelInspectionField[];
  readonly validate?: (tileset: ExtensionTileset) => readonly Diagnostic[];
  readonly write?: () => JsonValue;
}

export interface EditorExtension {
  readonly id: string;
  readonly tools: readonly ExtensionPart[];
  readonly pixelTools: readonly PixelTool[];
  readonly overlays: readonly OverlayPart[];
  readonly artworkPanel?: ComponentType<ArtworkPanelProps>;
  readonly paintColourPicker?: ComponentType<PaintColourPickerProps>;
  readonly artworkPreview?: ComponentType<ArtworkPreviewProps>;
  readonly workspaceControls?: ComponentType<WorkspaceControlsProps>;
  readonly workspaceLabel?: string;
  readonly onSession?: (settings: ExtensionSessionSettings) => void;
  readonly onWorkingSession?: (settings: ExtensionUiSettings) => void;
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
  const { id, tools = [], pixelTools = [], overlays = [], artworkPanel, paintColourPicker, artworkPreview, workspaceControls, workspaceLabel, onSession, onWorkingSession, inspectPixel, validate } = definition;
  checkPartIds([{ id }], 'extension');
  checkPartIds([...tools, ...pixelTools], 'tool in extension ' + id);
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
      overlays: new Map(overlays.map(({ id, marks }) => [id, (tile, limit) => marks(tile, state, limit)])),
      inspectPixel: inspectPixel && ((target) => inspectPixel(target, state)),
      validate: validate && ((tileset) => validate(tileset, state)),
      write: codec && (() => codec.write(state)),
    };
  }

  return {
    id,
    tools: tools.map(({ id, label }) => ({ id, label })),
    pixelTools,
    overlays: overlays.map(({ id, label, initiallyVisible }) => ({ id, label, initiallyVisible })),
    artworkPanel,
    paintColourPicker,
    artworkPreview,
    workspaceControls,
    workspaceLabel,
    onSession,
    onWorkingSession,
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
