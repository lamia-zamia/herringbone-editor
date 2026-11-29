import { useEffect, useRef } from 'react';
import type { RgbaImage } from '../core/rgba-image';
import { paintImage } from './paint-image';

export function PixelCanvas({ image, scale }: { image: RgbaImage; scale: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvasRef.current) {
      paintImage(canvasRef.current, image);
    }
  }, [image]);
  return <canvas ref={canvasRef} className="pixel-canvas" style={{ width: image.width * scale, height: image.height * scale }} />;
}
