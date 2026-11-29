import type { RecoveryEntry } from './project-recovery-queue';

export type { RecoveryEntry } from './project-recovery-queue';

const DATABASE_NAME = 'herringbone-wang-editor';
const STORE_NAME = 'recovery';
// GitHub Pages project sites of one owner share an origin.
export const recoveryScope = location.pathname.replace(/\/(?:index\.html)?$/, '') + '/';
const MAX_CLEAN_PROJECTS = 5;
const STORAGE_RETRY_MS = 500;

const indexKey = (scope: string) => 'recent-projects:' + scope;
const projectKey = (scope: string, id: string) => 'project:' + scope + id;
const recoveryLock = (scope: string, id: string) => 'herringbone-recovery:' + projectKey(scope, id);

let openingDatabase: Promise<IDBDatabase> | undefined;

function recoveryDatabase(): Promise<IDBDatabase> {
  openingDatabase ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => {
      const database = request.result;
      database.onclose = () => { openingDatabase = undefined; };
      database.onversionchange = () => {
        database.close();
        openingDatabase = undefined;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    openingDatabase = undefined;
    throw error;
  });
  return openingDatabase;
}

export function preferRecovery(id: string): void {
  try {
    sessionStorage.setItem(indexKey(recoveryScope), id);
  } catch {
    // The site-wide recent list still works when session storage is blocked.
  }
}

function isEntry(value: unknown): value is RecoveryEntry {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
    && 'fileName' in value && typeof value.fileName === 'string' && 'dirty' in value && typeof value.dirty === 'boolean';
}

function recoveryIndex(
  store: IDBObjectStore,
  scope: string,
  onRead: (entries: RecoveryEntry[]) => void,
  reject: (error: unknown) => void,
): void {
  const index = store.get(indexKey(scope));
  index.onsuccess = () => {
    try {
      const entries: unknown = index.result;
      if (entries === undefined) onRead([]);
      else if (Array.isArray(entries) && entries.every(isEntry)) onRead(entries);
      else throw new Error('The list of recovery snapshots is unreadable.');
    } catch (error) {
      reject(error);
      store.transaction.abort();
    }
  };
}

function recoveryPreference(): string | null {
  try {
    return sessionStorage.getItem(indexKey(recoveryScope));
  } catch {
    return null;
  }
}

function preferredRecovery(entries: readonly RecoveryEntry[]): RecoveryEntry | undefined {
  const preferred = recoveryPreference();
  return entries.find((entry) => entry.id === preferred) ?? entries[0];
}

async function readRecoveryIndex(scope: string): Promise<RecoveryEntry[]> {
  const database = await recoveryDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME);
    transaction.onabort = () => reject(transaction.error);
    recoveryIndex(transaction.objectStore(STORE_NAME), scope, resolve, reject);
  });
}

export async function readRecentRecoveries(): Promise<RecoveryEntry[]> {
  const entries = await readRecoveryIndex(recoveryScope);
  const first = preferredRecovery(entries);
  return first && first !== entries[0] ? [first, ...entries.filter((entry) => entry !== first)] : entries;
}

export async function readRecovery(id: string): Promise<{ entry: RecoveryEntry; project: string } | null> {
  const database = await recoveryDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME);
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore(STORE_NAME);
    recoveryIndex(store, recoveryScope, (entries) => {
      const entry = entries.find((candidate) => candidate.id === id);
      if (!entry) {
        resolve(null);
        return;
      }
      const request = store.get(projectKey(recoveryScope, entry.id));
      request.onsuccess = () => resolve(typeof request.result === 'string' ? { entry, project: request.result } : null);
    }, reject);
  });
}

export function protectRecovery<Result>(id: string, action: () => Promise<Result>): Promise<Result> {
  return navigator.locks ? navigator.locks.request(recoveryLock(recoveryScope, id), { mode: 'shared' }, action) : action();
}

export function holdRecovery(id: string): Promise<() => void> {
  return new Promise((resolve, reject) => {
    void protectRecovery(id, () => new Promise<void>((release) => resolve(release))).catch(reject);
  });
}

export async function discardRecovery(id: string): Promise<void> {
  if (!navigator.locks) throw new Error('This browser cannot safely discard recovery snapshots across tabs.');
  await navigator.locks.request(recoveryLock(recoveryScope, id), { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error('This recovery snapshot is in use by an open document or a pending write.');
    const database = await recoveryDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      const store = transaction.objectStore(STORE_NAME);
      recoveryIndex(store, recoveryScope, (entries) => {
        store.delete(projectKey(recoveryScope, id));
        store.put(entries.filter((entry) => entry.id !== id), indexKey(recoveryScope));
      }, reject);
    });
  });
}

function excessCleanIds(entries: RecoveryEntry[], entry: RecoveryEntry, cleanLimit: number): string[] {
  return entries.filter((previous) => previous.id !== entry.id && !previous.dirty)
    .slice(Math.max(0, cleanLimit - Number(!entry.dirty)))
    .map((previous) => previous.id);
}

async function writeRecovery(scope: string, entry: RecoveryEntry, project: string, cleanLimit: number,
  lockedIds: ReadonlySet<string>): Promise<void> {
  const database = await recoveryDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore(STORE_NAME);
    recoveryIndex(store, scope, (entries) => {
      const evicted = new Set(excessCleanIds(entries, entry, cleanLimit).filter((id) => lockedIds.has(id)));
      for (const id of evicted) store.delete(projectKey(scope, id));
      const retained = [entry, ...entries.filter((previous) => previous.id !== entry.id && !evicted.has(previous.id))];
      store.put(project, projectKey(scope, entry.id));
      store.put(retained, indexKey(scope));
    }, reject);
  });
}

async function writeWithRetention(scope: string, entry: RecoveryEntry, project: string, cleanLimit: number): Promise<void> {
  const locks = navigator.locks;
  const lockedIds = new Set<string>();
  const write = () => writeRecovery(scope, entry, project, cleanLimit, lockedIds);
  if (!locks) return write();

  // Serialize candidate selection with other writers. Snapshot locks are non-blocking because
  // active documents and queued writes can already hold those locks.
  return locks.request('herringbone-recovery-retention:' + scope, async () => {
    const candidates = excessCleanIds(await readRecoveryIndex(scope), entry, cleanLimit);
    const lockAndWrite = (index: number): Promise<void> => {
      const id = candidates[index];
      if (id === undefined) return write();
      return locks.request(recoveryLock(scope, id), { ifAvailable: true }, (lock) => {
        if (lock) lockedIds.add(id);
        return lockAndWrite(index + 1);
      });
    };
    await lockAndWrite(0);
  });
}

async function saveWithQuotaFallback(scope: string, entry: RecoveryEntry, project: string): Promise<void> {
  try {
    await writeWithRetention(scope, entry, project, MAX_CLEAN_PROJECTS);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') throw error;
    try {
      await writeWithRetention(scope, entry, project, 0);
    } catch (retryError) {
      if (!(retryError instanceof DOMException) || retryError.name !== 'QuotaExceededError') throw retryError;
      throw new Error('Browser storage is full. Existing unsaved recovery snapshots were kept.', { cause: retryError });
    }
  }
}

export async function saveRecovery(scope: string, entry: RecoveryEntry, project: string): Promise<void> {
  try {
    await saveWithQuotaFallback(scope, entry, project);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    await new Promise((resolve) => setTimeout(resolve, STORAGE_RETRY_MS));
    await saveWithQuotaFallback(scope, entry, project);
  }
}
