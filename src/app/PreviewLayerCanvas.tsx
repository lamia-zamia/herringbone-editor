import { useLayoutEffect, useRef } from 'react';
import type { ArtworkPreviewLayer } from '../extension-api/editor-extension';
import { context2d, displayImageData } from './paint-image';

export function PreviewLayerCanvas({ layer: { image, bounds, opacity }, zoom }: { layer: ArtworkPreviewLayer; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) context2d(canvas.current).putImageData(displayImageData(image), 0, 0);
  }, [image]);
  return <canvas ref={canvas} data-preview-layer="" aria-hidden="true" width={image.width} height={image.height}
    style={{ opacity, left: bounds.x * zoom, top: bounds.y * zoom, width: bounds.width * zoom, height: bounds.height * zoom }} />;
}
