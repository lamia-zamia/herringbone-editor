import type { RgbaImage } from '../core/rgba-image';
import { encodeRgbaPng } from '../format-stb/export-atlas';
import type { WorkerReply } from './request-worker';

self.onmessage = ({ data }: MessageEvent<RgbaImage>) => {
  try {
    const bytes = encodeRgbaPng(data);
    const encoded = bytes.buffer instanceof ArrayBuffer ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes.slice();
    const result = new Blob([encoded], { type: 'image/png' });
    self.postMessage({ result } satisfies WorkerReply<Blob>);
  } catch (error) {
    self.postMessage({ error: String(error) } satisfies WorkerReply<Blob>);
  }
};
