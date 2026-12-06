export type WorkerReply<Result> = { readonly result: Result } | { readonly error: string };

export function requestWorker<Request, Result>(
  createWorker: () => Worker,
  request: Request,
  signal: AbortSignal,
  operation: string,
  transfer: Transferable[] = [],
): Promise<Result> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = createWorker();
    const stop = () => {
      signal.removeEventListener('abort', cancel);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    };
    const fail = (error: unknown) => {
      stop();
      reject(error);
    };
    const cancel = () => fail(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<WorkerReply<Result>>) => {
      if ('error' in data) fail(new Error(data.error));
      else {
        stop();
        resolve(data.result);
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail(new Error(event.message || `The ${operation} worker stopped before completing the request.`));
    };
    worker.onmessageerror = () => fail(new Error(`The ${operation} result could not be read.`));
    try {
      worker.postMessage(request, { transfer });
    } catch (error) {
      fail(error);
    }
  });
}
