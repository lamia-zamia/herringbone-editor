import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { DocumentSession } from './document-state';
import { prepareProjectSerialization } from './project-file';
import {
  discardRecovery, preferRecovery, protectRecovery, readRecentRecoveries, recoveryScope, type RecoveryEntry,
} from './project-recovery';
import { createRecoveryQueue, type RecoverySnapshot } from './project-recovery-queue';
import type { RecoveryRequest, RecoveryResponse } from './project-recovery.worker';

export type { RecoverySnapshot } from './project-recovery-queue';

const WORKER_TIMEOUT_MS = 60_000;

class RecoveryWorkerFailure extends Error {}

function createRecoveryWriter() {
  let worker: Worker | undefined;
  let cancel: (() => void) | undefined;
  let stopped = false;

  function send(request: RecoveryRequest): Promise<void> {
    return new Promise((resolve, reject) => {
      const current = worker ??= new Worker(new URL('./project-recovery.worker.ts', import.meta.url), { type: 'module' });
      const finish = () => {
        clearTimeout(timer);
        current.onmessage = current.onerror = current.onmessageerror = null;
        cancel = undefined;
      };
      const failWorker = () => {
        finish();
        current.terminate();
        worker = undefined;
        reject(new RecoveryWorkerFailure('The recovery worker stopped before confirming the write.'));
      };
      const timer = setTimeout(failWorker, WORKER_TIMEOUT_MS);
      cancel = failWorker;
      current.onmessage = ({ data }: MessageEvent<RecoveryResponse>) => {
        finish();
        if ('error' in data) reject(new Error(data.error));
        else resolve();
      };
      current.onerror = current.onmessageerror = (event: Event) => {
        event.preventDefault();
        failWorker();
      };
      try {
        current.postMessage(request);
      } catch (error) {
        finish();
        reject(error);
      }
    });
  }

  return {
    async write(snapshot: RecoverySnapshot): Promise<void> {
      const request = { scope: recoveryScope, entry: snapshot.entry, project: prepareProjectSerialization(snapshot.project) };
      try {
        await send(request);
      } catch (error) {
        if (stopped || !(error instanceof RecoveryWorkerFailure)) throw error;
        await send(request);
      }
    },
    stop() {
      stopped = true;
      cancel?.();
      worker?.terminate();
      worker = undefined;
    },
  };
}

export function useProjectRecovery(
  snapshot: RecoverySnapshot | null,
  strokeActive: boolean,
  currentSession: () => DocumentSession | null,
  activeId: string | undefined,
  onPersisted: (id: string) => void,
  enabled: boolean,
) {
  const [recoveries, setRecoveries] = useState<RecoveryEntry[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [discardError, setDiscardError] = useState<string | null>(null);
  const [writeErrors, setWriteErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [automaticallyQueued] = useState(() => new WeakSet<DocumentSession>());
  const actionsRef = useRef<{ queue: ReturnType<typeof createRecoveryQueue>; discard: (entry: RecoveryEntry) => Promise<void> } | null>(null);
  const onWriteSucceeded = useEffectEvent((id: string) => {
    if (id === snapshot?.entry.id) preferRecovery(id);
    onPersisted(id);
  });

  const reportWriteError = useCallback((entry: RecoveryEntry, error: string | null) => {
    setWriteErrors((previous) => {
      if (error === null && !previous.has(entry.id)) return previous;
      const next = new Map(previous);
      if (error === null) next.delete(entry.id);
      else next.set(entry.id, 'Local recovery could not save ' + entry.fileName + '. ' + error);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let latestRead = 0;
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('project-recovery:' + recoveryScope);
    const refresh = () => {
      const read = ++latestRead;
      void readRecentRecoveries().then((entries) => {
        if (!active || read !== latestRead) return;
        setRecoveries(entries);
        setListError(null);
      }).catch(() => {
        if (!active || read !== latestRead) return;
        setRecoveries([]);
        setListError('Local recovery could not be opened.');
      });
    };
    const notifyChange = () => {
      refresh();
      channel?.postMessage(null);
    };
    const writer = createRecoveryWriter();
    const queue = createRecoveryQueue(writer.write, (entry, error) => {
      reportWriteError(entry, error);
      if (error === null) {
        onWriteSucceeded(entry.id);
        notifyChange();
      }
    });
    const discard = async (entry: RecoveryEntry) => {
      try {
        await discardRecovery(entry.id);
        if (!active) return;
        setDiscardError(null);
        reportWriteError(entry, null);
        notifyChange();
      } catch (error) {
        if (active) setDiscardError('Could not discard recovery for ' + entry.fileName + '. ' + String(error));
      }
    };
    actionsRef.current = { queue, discard };
    refresh();
    channel?.addEventListener('message', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      actionsRef.current = null;
      queue.stop();
      writer.stop();
      channel?.close();
      window.removeEventListener('focus', refresh);
    };
  }, [enabled, reportWriteError]);

  useEffect(() => {
    if (activeId === undefined) return;
    let release: () => void;
    let closed = false;
    const lifetime = new Promise<void>((resolve) => { release = resolve; });
    void protectRecovery(activeId, () => lifetime).catch((error: unknown) => {
      if (!closed) setListError('Could not protect the active recovery snapshot. ' + String(error));
    });
    return () => {
      closed = true;
      release();
    };
  }, [activeId]);

  const persist = useCallback(async (current: RecoverySnapshot): Promise<boolean> => {
    const actions = actionsRef.current;
    if (!actions) return false;
    try {
      return await protectRecovery(current.entry.id, () => actions.queue.save(current));
    } catch (error) {
      if (actions === actionsRef.current) reportWriteError(current.entry, String(error));
      return false;
    }
  }, [reportWriteError]);
  const discard = (entry: RecoveryEntry) => actionsRef.current?.discard(entry);

  const flush = useEffectEvent((scheduled?: DocumentSession) => {
    if (!snapshot || snapshot.session !== currentSession() || snapshot.session.untouchedRecovery
      || (scheduled && (scheduled !== snapshot.session || strokeActive)) || automaticallyQueued.has(snapshot.session)) return;
    automaticallyQueued.add(snapshot.session);
    void persist(snapshot).then((saved) => {
      if (!saved) automaticallyQueued.delete(snapshot.session);
    });
  });

  useEffect(() => {
    if (!enabled) return;
    const flushWhenHidden = () => { if (document.visibilityState === 'hidden') flush(); };
    const flushOnPageHide = () => flush();
    document.addEventListener('visibilitychange', flushWhenHidden);
    window.addEventListener('pagehide', flushOnPageHide);
    return () => {
      document.removeEventListener('visibilitychange', flushWhenHidden);
      window.removeEventListener('pagehide', flushOnPageHide);
    };
  }, [enabled]);

  const session = snapshot?.session;
  useEffect(() => {
    if (!session || strokeActive || session.untouchedRecovery) return;
    const timer = window.setTimeout(() => flush(session), 350);
    return () => window.clearTimeout(timer);
  }, [session, strokeActive]);

  const error = [listError, discardError, ...writeErrors.values()].filter(Boolean).join(' ') || null;
  return { recoveries, error, persist, discard };
}
