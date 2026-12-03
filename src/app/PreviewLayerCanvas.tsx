import { useLayoutEffect, useRef } from 'react';
import type { ArtworkPreviewLayer } from '../extension-api/editor-extension';
import { context2d, displayImageData } from './paint-image';

export function PreviewLayerCanvas({ layer: { id, image, bounds, opacity }, zoom }: { layer: ArtworkPreviewLayer; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) context2d(canvas.current).putImageData(displayImageData(image), 0, 0);
  }, [image]);
  // Snap shared edges together so adjacent canvases do not leave a device-pixel gap.
  const ratio = window.devicePixelRatio;
  const edge = (coordinate: number) => Math.round(coordinate * zoom * ratio) / ratio;
  const left = edge(bounds.x);
  const top = edge(bounds.y);
  return <canvas ref={canvas} data-preview-layer={id ?? ''} aria-hidden="true" width={image.width} height={image.height}
    style={{ opacity, left, top, width: edge(bounds.x + bounds.width) - left, height: edge(bounds.y + bounds.height) - top }} />;
}
