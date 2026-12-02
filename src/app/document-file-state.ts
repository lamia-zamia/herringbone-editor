import type { EditorExtension } from '../extension-api/editor-extension';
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
