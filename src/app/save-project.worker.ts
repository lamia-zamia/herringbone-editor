import { serializeProject, type ProjectSerializationInput } from './project-file';
import type { WorkerReply } from './request-worker';

self.onmessage = ({ data }: MessageEvent<ProjectSerializationInput>) => {
  try {
    const result = new Blob([serializeProject(data)], { type: 'application/json' });
    self.postMessage({ result } satisfies WorkerReply<Blob>);
  } catch (error) {
    self.postMessage({ error: String(error) } satisfies WorkerReply<Blob>);
  }
};
