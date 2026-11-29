import type { DocumentSession } from './document-state';
import type { ProjectSnapshot } from './project-file';

export interface RecoveryEntry {
  readonly id: string;
  readonly fileName: string;
  readonly dirty: boolean;
}

export interface RecoverySnapshot {
  readonly session: DocumentSession;
  readonly entry: RecoveryEntry;
  readonly project: ProjectSnapshot;
}

interface PendingRecovery {
  readonly snapshot: RecoverySnapshot;
  readonly result: Promise<boolean>;
  finish(saved: boolean): void;
}

const MAX_QUEUED_DOCUMENTS = 4;

export function createRecoveryQueue(
  write: (snapshot: RecoverySnapshot) => Promise<void>,
  onResult: (entry: RecoveryEntry, error: string | null) => void,
) {
  const pending = new Map<string, PendingRecovery>();
  let inFlight: PendingRecovery | undefined;
  let stopped = false;

  async function drain() {
    if (inFlight) return;
    for (const [id, request] of pending) {
      pending.delete(id);
      inFlight = request;
      let failure: string | null = null;
      try {
        await write(request.snapshot);
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      if (stopped) return;
      onResult(request.snapshot.entry, failure);
      request.finish(failure === null);
      inFlight = undefined;
    }
  }

  return {
    save(snapshot: RecoverySnapshot): Promise<boolean> {
      if (stopped) return Promise.resolve(false);
      const { entry } = snapshot;
      const previous = pending.get(entry.id);
      const matching = previous ?? inFlight;
      if (matching?.snapshot.session === snapshot.session) return matching.result;
      const inFlightId = inFlight?.snapshot.entry.id;
      const queuedDocuments = pending.size + Number(inFlightId !== undefined && !pending.has(inFlightId));
      if (!previous && inFlightId !== entry.id && queuedDocuments >= MAX_QUEUED_DOCUMENTS) {
        onResult(entry, 'The recovery queue is full.');
        return Promise.resolve(false);
      }
      previous?.finish(false);
      let finish: (saved: boolean) => void;
      const result = new Promise<boolean>((resolve) => { finish = resolve; });
      pending.set(entry.id, { snapshot, result, finish: (saved) => finish(saved) });
      void drain();
      return result;
    },
    stop() {
      stopped = true;
      for (const request of pending.values()) request.finish(false);
      inFlight?.finish(false);
      pending.clear();
    },
  };
}

