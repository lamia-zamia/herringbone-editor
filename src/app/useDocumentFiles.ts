import { useEffect, useMemo, useRef, useState } from 'react';
import type { Diagnostic } from '../core/diagnostic';
import type { TilesetConfig } from '../core/tileset';
import type { EditorExtension } from '../extension-api/editor-extension';
import { createAtlasTemplate, openDraft } from '../format-stb/atlas-draft';
import { encodePng, encodeProject, openDocumentSession, projectSnapshot } from './document-file-state';
import { isDirty, type DocumentSession, type DocumentStore } from './document-state';
import { writeExtensionData, type ExtensionData } from './extension-host';
import { importDocument } from './import-document';
import { defaultMapSettings } from './map-settings';
import type { ProjectDocument } from './project-file';
import { holdRecovery, preferRecovery, readRecentRecoveries, readRecovery, type RecoveryEntry } from './project-recovery';
import { useProjectRecovery, type RecoverySnapshot } from './useProjectRecovery';
import { openWorkingSession, type WorkingSession } from './working-session';

function recoverySnapshot(session: DocumentSession, extensionData: ExtensionData): RecoverySnapshot {
  return { session, entry: { id: session.id, fileName: session.fileName, dirty: isDirty(session) }, project: projectSnapshot(session, extensionData) };
}

function download(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useDocumentFiles(extensions: readonly EditorExtension[], store: DocumentStore, session: DocumentSession | null,
  strokeActive: boolean, onOpened: (project: ProjectDocument, workingSession: WorkingSession) => void, standalone: boolean) {
  const [diagnostics, setDiagnostics] = useState<readonly Diagnostic[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const opening = useRef<AbortController | null>(null);
  const saving = useRef<AbortController | null>(null);
  const exporting = useRef<AbortController | null>(null);
  const recoverySource = useRef<{ documentId: string; release: () => void } | null>(null);
  const workingSession = useRef<WorkingSession | null>(null);
  const extensionState = session?.current.extensionState;
  const unknown = session?.unknownExtensionData;
  const serialized = useMemo(() => standalone && extensionState && unknown ? writeExtensionData(extensions, extensionState, unknown) : null,
    [extensions, extensionState, unknown, standalone]);
  const extensionData = serialized?.data;
  const snapshot = useMemo(() => session && extensionData ? recoverySnapshot(session, extensionData) : null, [session, extensionData]);
  const { recoveries, error: recoveryError, persist, discard } = useProjectRecovery(
    snapshot, strokeActive, () => store.getState().session, standalone ? session?.id : undefined,
    (id) => {
      if (workingSession.current?.documentId === id) workingSession.current.saved();
      if (recoverySource.current?.documentId !== id) return;
      recoverySource.current.release();
      recoverySource.current = null;
    }, standalone,
  );

  useEffect(() => () => {
    opening.current?.abort();
    saving.current?.abort();
    exporting.current?.abort();
    recoverySource.current?.release();
    recoverySource.current = null;
  }, []);

  const snapshotFor = (active: DocumentSession) => {
    if (active === session) return snapshot;
    const data = active.current.extensionState === extensionState && active.unknownExtensionData === unknown
      ? extensionData : writeExtensionData(extensions, active.current.extensionState, active.unknownExtensionData).data;
    return data ? recoverySnapshot(active, data) : null;
  };

  const open = async (project: ProjectDocument, sourceDiagnostics: readonly Diagnostic[], signal: AbortSignal,
    recovery?: { entry: RecoveryEntry; release: () => void }, isNew = false) => {
    const id = crypto.randomUUID();
    const opened = openDocumentSession(project, extensions, id, isNew || recovery?.entry.dirty === true, recovery !== undefined);
    const active = store.getState().session;
    if (active && isDirty(active)) {
      if (!window.confirm('You have unsaved changes to ' + active.fileName + '. Replace this document?')) return;
      const settled = store.dispatch({ type: 'finish' }).session;
      if (!settled) return;
      const latest = snapshotFor(settled);
      if (latest) {
        if (!await persist(latest)) throw new Error('The current changes could not be saved for recovery.');
      } else if (!window.confirm('An extension error prevents recovery for ' + settled.fileName
        + '. Discard its unsaved changes and open the replacement?')) {
        return;
      }
      signal.throwIfAborted();
      if (store.getState().session !== settled) {
        throw new Error('The current document changed while saving its recovery snapshot. Open the other document again when editing is finished.');
      }
    } else if (active && !active.untouchedRecovery) {
      const latest = snapshotFor(active);
      if (latest) void persist(latest);
    }
    signal.throwIfAborted();
    saving.current?.abort();
    exporting.current?.abort();
    const working = openWorkingSession(id, recovery?.entry.id);
    workingSession.current = working;
    recoverySource.current?.release();
    recoverySource.current = recovery ? { documentId: id, release: recovery.release } : null;
    store.dispatch({ type: 'open', session: opened.session });
    if (recovery) preferRecovery(recovery.entry.id);
    setDiagnostics([...sourceDiagnostics, ...opened.diagnostics]);
    setFileError(null);
    onOpened(project, working);
    for (const extension of extensions) {
      extension.onWorkingSession?.(working.extension(extension.id));
    }
  };

  const requestOpen = async (prefix: string, action: (signal: AbortSignal) => Promise<void>) => {
    opening.current?.abort();
    const request = new AbortController();
    opening.current = request;
    setFileError(null);
    try {
      await action(request.signal);
    } catch (error) {
      if (!request.signal.aborted) setFileError(prefix + ' ' + String(error));
    } finally {
      if (opening.current === request) opening.current = null;
    }
  };

  const load = (source?: File | RecoveryEntry) => requestOpen(source instanceof File ? 'Open failed.' : 'Recovery failed.', async (signal) => {
    const restoreId = source instanceof File ? undefined : source?.id ?? (await readRecentRecoveries())[0]?.id;
    signal.throwIfAborted();
    const release = restoreId === undefined ? undefined : await holdRecovery(restoreId);
    try {
      signal.throwIfAborted();
      const recovery = restoreId === undefined ? null : await readRecovery(restoreId);
      signal.throwIfAborted();
      const input = source instanceof File ? source : recovery?.project;
      if (input === undefined) throw new Error('This recovery snapshot is no longer available.');
      const result = await importDocument(input, signal);
      signal.throwIfAborted();
      if (result.document) await open(result.document, result.diagnostics, signal,
        recovery && release ? { entry: recovery.entry, release } : undefined);
      else setDiagnostics(result.diagnostics);
    } finally {
      if (recoverySource.current?.release !== release) release?.();
    }
  });

  const create = (config: TilesetConfig, guides: boolean) => requestOpen('Template could not be created.', async (signal) => {
    const base = createAtlasTemplate(config, guides);
    await open({
      fileName: 'Untitled tileset', draft: openDraft(base, guides), mapSettings: defaultMapSettings(config.shortSide), extensionData: {},
    }, [], signal, undefined, true);
  });

  const save = async () => {
    const active = store.dispatch({ type: 'checkpoint' }).session;
    if (!active) return;
    const latest = snapshotFor(active);
    if (!latest) {
      setFileError('Project save failed. Undo the extension change that caused the serialization error.');
      return;
    }
    saving.current?.abort();
    const request = new AbortController();
    saving.current = request;
    try {
      const blob = await encodeProject(latest.project, request.signal);
      request.signal.throwIfAborted();
      download(active.fileName.replace(/\.png$/i, '') + '.wang.json', blob);
      store.dispatch({ type: 'saved', id: active.id, revision: active.current.revision });
      setFileError(null);
    } catch (error) {
      if (!request.signal.aborted) setFileError('Project save failed. ' + String(error));
    } finally {
      if (saving.current === request) saving.current = null;
    }
  };

  const exportPng = async () => {
    const active = store.getState().session;
    if (!active) return;
    exporting.current?.abort();
    const request = new AbortController();
    exporting.current = request;
    try {
      const blob = await encodePng(active.current, request.signal);
      request.signal.throwIfAborted();
      download(active.fileName.replace(/\.png$/i, '') + '-edited.png', blob);
      setFileError(null);
    } catch (error) {
      if (!request.signal.aborted) setFileError('PNG export failed. ' + String(error));
    } finally {
      if (exporting.current === request) exporting.current = null;
    }
  };

  const cancelOpen = () => {
    opening.current?.abort();
    setFileError(null);
  };

  const discardSnapshot = (entry: RecoveryEntry) => {
    if (!window.confirm('Discard the recovery snapshot for ' + entry.fileName + '? Changes stored in this snapshot will be lost.')) return;
    opening.current?.abort();
    void discard(entry);
  };

  const rebuild = () => {
    try {
      const before = store.getState();
      const after = store.dispatch({ type: 'rebuild' }, () => window.confirm(
        'This rebuild exceeds the undo history limit and cannot be undone. Continuing will clear all undo and redo history. Rebuild anyway?',
      ));
      if (before === after) return false;
      setFileError(null);
      setDiagnostics([]);
      return true;
    } catch (error) {
      setFileError('Atlas rebuild failed. ' + String(error));
      return false;
    }
  };

  return { recoveries, recoveryError, discardSnapshot, canSave: Boolean(snapshot), fileError,
    diagnostics: serialized ? [...diagnostics, ...serialized.diagnostics] : diagnostics, load, create, save, exportPng, cancelOpen, rebuild };
}
