import { serializeProject, type ProjectSerializationInput } from './project-file';
import { saveRecovery, type RecoveryEntry } from './project-recovery';

export interface RecoveryRequest {
  readonly scope: string;
  readonly entry: RecoveryEntry;
  readonly project: ProjectSerializationInput;
}

export type RecoveryResponse = { readonly saved: true } | { readonly error: string };

self.onmessage = ({ data }: MessageEvent<RecoveryRequest>) => {
  void Promise.resolve().then(() => saveRecovery(data.scope, data.entry, serializeProject(data.project))).then(
    () => self.postMessage({ saved: true } satisfies RecoveryResponse),
    (error: unknown) => self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies RecoveryResponse),
  );
};
