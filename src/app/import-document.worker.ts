import type { Diagnostic } from '../core/diagnostic';
import { openDraft } from '../format-stb/atlas-draft';
import { importAtlasPng } from '../format-stb/read-atlas';
import { MAX_PNG_BYTES } from '../png/decode-png';
import { defaultMapSettings } from './map-settings';
import { MAX_PROJECT_BYTES, parseProject, type ProjectDocument } from './project-file';
import type { WorkerReply } from './request-worker';

export interface ImportResult {
  readonly document: ProjectDocument | null;
  readonly diagnostics: readonly Diagnostic[];
}

async function readDocument(source: File | string): Promise<ImportResult> {
  if (typeof source === 'string') return { document: parseProject(source), diagnostics: [] };
  const isProject = /\.json$/i.test(source.name) || source.type === 'application/json';
  const byteLimit = isProject ? MAX_PROJECT_BYTES : MAX_PNG_BYTES;
  if (source.size > byteLimit) {
    throw new Error(`The ${isProject ? 'project' : 'PNG'} exceeds the ${byteLimit / 1024 ** 2} MiB file limit.`);
  }
  if (isProject) {
    const bytes = await source.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (error) {
      throw new Error('The project file must contain valid UTF-8 text.', { cause: error });
    }
    return { document: parseProject(text), diagnostics: [] };
  }

  const { tileset, diagnostics } = importAtlasPng(new Uint8Array(await source.arrayBuffer()));
  return {
    document: tileset ? {
      fileName: source.name,
      draft: openDraft(tileset),
      mapSettings: defaultMapSettings(tileset.config.shortSide),
      extensionData: {},
    } : null,
    diagnostics,
  };
}

self.onmessage = ({ data }: MessageEvent<File | string>) => {
  void readDocument(data).then((result) => {
    const draft = result.document?.draft;
    const buffers = draft ? new Set([
      draft.base.sourceAtlas.pixels.buffer,
      ...draft.base.tiles.map((tile) => tile.pixels.pixels.buffer),
      ...draft.tiles.map((tile) => tile.pixels.pixels.buffer),
    ]) : [];
    self.postMessage({ result } satisfies WorkerReply<ImportResult>, { transfer: [...buffers] });
  }).catch((error: unknown) => {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies WorkerReply<ImportResult>);
  });
};
