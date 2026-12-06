import type { EditorExtension } from '../extension-api/editor-extension';
import { draftImage } from '../format-stb/atlas-draft';
import { EMPTY_ARTWORK, type DocumentSession } from './document-state';
import { readExtensionData, type ExtensionData } from './extension-host';
import { prepareProjectSerialization, type ProjectDocument, type ProjectSnapshot } from './project-file';
import { requestWorker } from './request-worker';

export function openDocumentSession(project: ProjectDocument | ProjectSnapshot, extensions: readonly EditorExtension[], id: string,
  dirty: boolean, untouchedRecovery: boolean) {
  const { unknown, state, diagnostics } = readExtensionData(extensions, project.extensionData);
  const artwork = 'artwork' in project ? project.artwork : EMPTY_ARTWORK;
  const session: DocumentSession = {
    id, fileName: project.fileName, unknownExtensionData: unknown, untouchedRecovery, savedRevision: dirty ? null : 0,
    nextTileId: project.draft.base.nextTileId ?? 0,
    current: { draft: project.draft, artwork, extensionState: state, mapSettings: project.mapSettings, revision: 0 },
  };
  return { session, diagnostics };
}

export function projectSnapshot(session: DocumentSession, extensionData: ExtensionData): ProjectSnapshot {
  const { draft, artwork, mapSettings } = session.current;
  const base = draft.base.nextTileId === session.nextTileId ? draft.base : { ...draft.base, nextTileId: session.nextTileId };
  return { fileName: session.fileName, draft: base === draft.base ? draft : { ...draft, base }, artwork, mapSettings, extensionData };
}

export function encodeProject(snapshot: ProjectSnapshot, signal: AbortSignal): Promise<Blob> {
  return requestWorker(
    () => new Worker(new URL('./save-project.worker.ts', import.meta.url), { type: 'module' }),
    prepareProjectSerialization(snapshot), signal, 'project save',
  );
}

export function encodePng({ draft, artwork }: DocumentSession['current'], signal: AbortSignal): Promise<Blob> {
  const image = draftImage(draft, artwork);
  // An unchanged export can borrow the document's atlas. Transfer only an owned snapshot.
  const pixels = image === draft.base.sourceAtlas ? Uint8Array.from(image.pixels) : image.pixels;
  return requestWorker(
    () => new Worker(new URL('./export-png.worker.ts', import.meta.url), { type: 'module' }),
    { ...image, pixels }, signal, 'PNG export', [pixels.buffer],
  );
}
