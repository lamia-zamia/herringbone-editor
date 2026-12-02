import type { RgbaImage } from '../core/rgba-image';
import type { Tile } from '../core/tileset';
import type { EditorExtension } from '../extension-api/editor-extension';
import { draftImage, inspectDraft, type AtlasDraft, type AtlasDraftAnalysis } from '../format-stb/atlas-draft';
import { encodeRgbaPng } from '../format-stb/export-atlas';
import { encodeProject, openDocumentSession, projectSnapshot } from './document-file-state';
import { createDocumentStore, isDirty, type DocumentSession, type DocumentStore } from './document-state';
import { createTileSelector, validateWithExtensions, withStatelessExtensions, writeExtensionData } from './extension-host';
import type { ProjectDocument, ProjectSnapshot } from './project-file';

export { importDocument } from './import-document';
export { parseProject, type ProjectDocument, type ProjectSnapshot } from './project-file';

export function canonicalTiles(analysis: AtlasDraftAnalysis): readonly Tile[] | null {
  return analysis.exportable ? analysis.slots.map((slot) => (analysis.claims.get(slot) as readonly Tile[])[0] as Tile) : null;
}

interface ArtworkDocumentBinding {
  readonly store: DocumentStore;
  readonly mountKey: string;
}

const bindings = new WeakMap<ArtworkDocument, ArtworkDocumentBinding>();

export function artworkDocumentBinding(document: ArtworkDocument): ArtworkDocumentBinding {
  return bindings.get(document) as ArtworkDocumentBinding;
}

export interface ArtworkDocumentOptions {
  readonly id?: string;
  readonly dirty?: boolean;
  readonly extensions?: readonly EditorExtension[];
}

export function createArtworkDocument(project: ProjectDocument | ProjectSnapshot, options: ArtworkDocumentOptions = {}) {
  const mountKey = crypto.randomUUID();
  const { id = mountKey, dirty = false, extensions = [] } = options;
  const { session, diagnostics } = openDocumentSession(project, extensions, id, dirty, false);
  const store = createDocumentStore();
  store.dispatch({ type: 'open', session });
  const currentSession = () => store.getState().session as DocumentSession;
  const documentSnapshot = (current: DocumentSession, strokeActive: boolean) => {
    const { revision, draft, artwork, mapSettings } = current.current;
    return { fileName: current.fileName, revision, dirty: isDirty(current), draft, artwork, mapSettings, strokeActive } as const;
  };
  let latestSession = session;
  let latestSnapshot = documentSnapshot(session, false);
  const selectTile = createTileSelector();
  let latestLayout: { draft: AtlasDraft; tiles: readonly Tile[] | null } | undefined;
  let latestImage: { revision: number; image: RgbaImage } | undefined;
  const readImage = () => {
    const { revision, draft, artwork } = currentSession().current;
    if (latestImage?.revision === revision) return latestImage.image;
    const image = draftImage(draft, artwork);
    latestImage = { revision, image };
    return image;
  };
  const capture = () => {
    const active = currentSession();
    const { data, diagnostics } = writeExtensionData(extensions, active.current.extensionState, active.unknownExtensionData);
    if (!data) throw new Error(diagnostics.map(({ message }) => message).join(' '));
    return { snapshot: projectSnapshot(active, data), revision: active.current.revision };
  };
  const document = {
    id,
    diagnostics,
    subscribe(listener: () => void) {
      let previous = document.read();
      return store.subscribe(() => {
        const next = document.read();
        if (previous !== next) {
          previous = next;
          listener();
        }
      });
    },
    read() {
      const current = currentSession();
      const strokeActive = store.getState().stroke !== null;
      if (latestSession !== current || latestSnapshot.strokeActive !== strokeActive) {
        latestSession = current;
        latestSnapshot = documentSnapshot(current, strokeActive);
      }
      return latestSnapshot;
    },
    readTiles() {
      const { draft, artwork } = currentSession().current;
      if (latestLayout?.draft !== draft) latestLayout = { draft, tiles: canonicalTiles(inspectDraft(draft)) };
      const { tiles } = latestLayout;
      return tiles && { config: draft.config, tiles: tiles.map((tile) => selectTile(artwork, tile)) };
    },
    readImage,
    exportPng(previewExtensions?: readonly EditorExtension[]) {
      const { draft, artwork, extensionState } = currentSession().current;
      const registrations = previewExtensions
        ? [...extensions, ...previewExtensions.filter(({ id }) => !extensions.some((extension) => extension.id === id))]
        : extensions;
      const errors = validateWithExtensions(registrations, {
        config: draft.config, tiles: draft.tiles.map((tile) => selectTile(artwork, tile)),
      }, withStatelessExtensions(registrations, extensionState)).filter(({ severity }) => severity === 'error');
      if (errors.length) throw new Error(errors.map(({ message }) => message).join(' '));
      return encodeRgbaPng(readImage());
    },
    capture,
    async serialize(signal = new AbortController().signal) {
      store.dispatch({ type: 'checkpoint' });
      const { snapshot, revision } = capture();
      const blob = await encodeProject(snapshot, signal);
      const text = await blob.text();
      signal.throwIfAborted();
      return { text, revision };
    },
    markSaved(revision: number) {
      store.dispatch({ type: 'saved', id, revision });
    },
  };
  bindings.set(document, { store, mountKey });
  return document;
}

export type ArtworkDocument = ReturnType<typeof createArtworkDocument>;
