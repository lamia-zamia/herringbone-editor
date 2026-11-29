import type { ImportResult } from './import-document.worker';
import { requestWorker } from './request-worker';

export function importDocument(source: File | string, signal: AbortSignal): Promise<ImportResult> {
  return requestWorker(
    () => new Worker(new URL('./import-document.worker.ts', import.meta.url), { type: 'module' }),
    source, signal, 'import',
  );
}
