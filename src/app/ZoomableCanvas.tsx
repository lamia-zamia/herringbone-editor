import { useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent } from 'react';
import { rectContains } from '../core/rgba-image';
import { pixelOffset, tileArtwork, type PixelPoint } from './artwork';
import { ArtworkCanvas, indexRects, pointerPixel, type ArtworkPlacement, type ArtworkSurface, type Outline } from './ArtworkCanvas';
import type { ArtworkEditor } from './useArtworkEditor';
import './canvas-viewport.css';

const MAX_DISPLAY_SIDE = 16384;
const MIN_ZOOM = 1 / 32;
const MAX_ZOOM = 64;
const ZOOM_STEPS: readonly number[] = [MIN_ZOOM, 1 / 16, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, MAX_ZOOM];

interface ZoomableCanvasProps {
  surface: ArtworkSurface | null;
  editor: ArtworkEditor;
  outlines: readonly Outline[];
  tileOutlineControl?: { visible: boolean; onChange: (visible: boolean) => void };
  label: string;
  idleReadout: string;
  readOnly?: boolean;
  tileCheckerboard?: boolean;
  onInspect?: (placement: ArtworkPlacement) => void;
  onInspectPoint?: (point: PixelPoint) => void;
}

interface Camera {
  readonly zoom: number;
  readonly center: PixelPoint;
}

interface PanGesture {
  readonly pointerId: number;
  readonly start: PixelPoint;
  readonly camera: Camera;
}

export function ZoomableCanvas({
  surface, editor, outlines, tileOutlineControl, label, idleReadout, readOnly = false, tileCheckerboard = false, onInspect, onInspectPoint,
}: ZoomableCanvasProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const spaceHeld = useRef(false);
  const pointerInside = useRef(false);
  const pan = useRef<PanGesture | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera | null>(null);
  const [panning, setPanning] = useState(false);
  const [hover, setHover] = useState<PixelPoint | null>(null);
  const hasSurface = surface !== null;
  const width = surface?.width ?? 1;
  const height = surface?.height ?? 1;
  const placements = surface?.placements;
  const clearedAreas = surface?.clearedAreas;
  const findPlacement = useMemo(() => indexRects(placements ?? [], ({ rect }) => rect), [placements]);
  const findClearedArea = useMemo(() => clearedAreas && indexRects(clearedAreas, (rect) => rect), [clearedAreas]);
  const leftInset = Math.min(58, size.width / 5);
  const rightInset = Math.min(16, size.width / 12);
  const topInset = Math.min(tileOutlineControl ? 46 : 16, size.height / 4);
  const bottomInset = Math.min(16, size.height / 8);
  const focus = {
    x: (size.width + leftInset - rightInset) / 2,
    y: (size.height + topInset - bottomInset) / 2,
  };
  const maxZoom = Math.min(MAX_ZOOM, MAX_DISPLAY_SIDE / Math.max(width, height));
  const fitRatio = Math.min(
    Math.max(1, size.width - leftInset - rightInset) / width,
    Math.max(1, size.height - topInset - bottomInset) / height,
    maxZoom,
  );
  const fit: Camera = {
    zoom: fitRatio >= 1 ? Math.floor(fitRatio) : fitRatio,
    center: { x: width / 2, y: height / 2 },
  };
  const minZoom = Math.min(MIN_ZOOM, fit.zoom / 4);
  const activeCamera = camera ?? fit;
  const zoom = Math.min(maxZoom, activeCamera.zoom);

  const zoomBy = (direction: -1 | 1, cursor = focus) => {
    setCamera((current) => {
      const previous = current ?? fit;
      const oldZoom = Math.min(maxZoom, previous.zoom);
      const step = direction === 1
        ? ZOOM_STEPS.find((level) => level > oldZoom) ?? maxZoom
        : ZOOM_STEPS.reduce((last, level) => level < oldZoom ? level : last, minZoom);
      const nextZoom = Math.min(maxZoom, Math.max(minZoom, step));
      if (nextZoom === oldZoom) return current;
      const delta = 1 / oldZoom - 1 / nextZoom;
      return {
        zoom: nextZoom,
        center: {
          x: previous.center.x + (cursor.x - focus.x) * delta,
          y: previous.center.y + (cursor.y - focus.y) * delta,
        },
      };
    });
  };

  const wheel = useEffectEvent((event: WheelEvent, stage: HTMLDivElement) => {
    if (event.ctrlKey || event.metaKey || event.deltaY === 0 || pan.current || editor.strokeActive) return;
    if (event.target instanceof Element && event.target.closest('.canvas-options')) return;
    event.preventDefault();
    const bounds = stage.getBoundingClientRect();
    zoomBy(event.deltaY > 0 ? -1 : 1, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  });

  useEffect(() => {
    const stage = viewport.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setSize((current) => current.width === width && current.height === height ? current : { width, height });
    });
    observer.observe(stage);

    const handleWheel = (event: WheelEvent) => wheel(event, stage);
    const keyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
      if (!pointerInside.current && !stage.contains(document.activeElement)) return;
      if (event.code === 'Space') {
        if (event.target instanceof HTMLElement && event.target.closest('button, a')
          && !(pointerInside.current && event.target.closest('.workspace-tools'))) return;
        event.preventDefault();
        spaceHeld.current = true;
      } else if (event.key === '0') {
        event.preventDefault();
        setCamera(null);
      }
    };
    const clearSpace = () => { spaceHeld.current = false; };
    const keyUp = (event: KeyboardEvent) => { if (event.code === 'Space') clearSpace(); };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', clearSpace);
    return () => {
      observer.disconnect();
      stage.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', clearSpace);
    };
  }, [hasSurface]);

  if (!surface) return null;

  const start = (event: PointerEvent<HTMLDivElement>) => {
    const stage = event.currentTarget;
    if (event.target instanceof Element && event.target.closest('.canvas-options')) return;
    const primary = event.button === 0;
    if (primary || event.button === 1) stage.focus({ preventScroll: true });
    if (event.button === 1 || (primary && spaceHeld.current)) {
      event.preventDefault();
      event.stopPropagation();
      if (pan.current || editor.strokeActive) return;
      pan.current = {
        pointerId: event.pointerId,
        start: { x: event.clientX, y: event.clientY },
        camera: { ...activeCamera, zoom },
      };
      stage.setPointerCapture(event.pointerId);
      setPanning(true);
      setHover(null);
      return;
    }

    if (!(event.target instanceof HTMLCanvasElement)) return;
    const inspect = primary && !event.altKey && onInspectPoint && (readOnly || editor.tool === 'inspect');
    if (inspect) {
      const point = pointerPixel(event.target, event);
      if (rectContains({ x: 0, y: 0, width, height }, point.x, point.y)) onInspectPoint(point);
    }
    if (readOnly || inspect) event.stopPropagation();
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = pan.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const { zoom, center } = gesture.camera;
    setCamera({
      zoom,
      center: {
        x: center.x - (event.clientX - gesture.start.x) / zoom,
        y: center.y - (event.clientY - gesture.start.y) / zoom,
      },
    });
  };

  const stop = (event: PointerEvent<HTMLDivElement>) => {
    if (pan.current?.pointerId !== event.pointerId) return;
    pan.current = null;
    setPanning(false);
  };

  let readout = idleReadout;
  if (hover && rectContains({ x: 0, y: 0, width, height }, hover.x, hover.y)) {
    const placement = findPlacement(hover);
    const image = placement ? tileArtwork(editor.artwork, placement.tile)
      : findClearedArea?.(hover) ? undefined : surface.background;
    const local = placement ? { x: hover.x - placement.rect.x, y: hover.y - placement.rect.y } : hover;
    const offset = image && pixelOffset(image, local);
    const sample = image && offset !== undefined ? Array.from(image.pixels.subarray(offset, offset + 4)) : [0, 0, 0, 0];
    readout = 'x ' + hover.x + ', y ' + hover.y + ' · RGBA ' + sample.join(', ') + (placement ? ' · ' + placement.tile.id : '');
  }

  const percent = zoom * 100;
  return (
    <div className="image-view">
      <div className="canvas-viewport" ref={viewport} role="group" aria-label="Canvas viewport" tabIndex={0}
        data-panning={panning}
        onPointerEnter={() => { pointerInside.current = true; }}
        onPointerLeave={() => { pointerInside.current = false; }}
        onPointerDownCapture={start} onPointerMove={move} onPointerUp={stop}
        onPointerCancel={stop} onLostPointerCapture={stop}
        onAuxClick={(event) => { if (event.button === 1) event.preventDefault(); }}>
        <div className="canvas-world" data-tile-checkerboard={tileCheckerboard} style={{
          left: focus.x - activeCamera.center.x * zoom,
          top: focus.y - activeCamera.center.y * zoom,
          visibility: size.width && size.height ? 'visible' : 'hidden',
        }}>
          {tileCheckerboard && surface.placements.map(({ rect }) => (
            <div key={rect.x + ':' + rect.y} className="pixel-canvas canvas-tile-background" aria-hidden="true"
              style={{ left: rect.x * zoom, top: rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom }} />
          ))}
          <ArtworkCanvas surface={surface} editor={editor} zoom={zoom} outlines={outlines} label={label} findPlacement={findPlacement}
            onInspect={onInspect} onHover={setHover} />
        </div>
        {tileOutlineControl && <div className="canvas-options">
          <label>
            <input type="checkbox" checked={tileOutlineControl.visible}
              onChange={(event) => tileOutlineControl.onChange(event.target.checked)} /> Tile outlines
          </label>
        </div>}
      </div>
      <div className="canvas-footer">
        <span className="pixel-readout" title={readout}>{readout}</span>
        <div className="canvas-zoom" aria-label="Canvas zoom">
          <button type="button" aria-label="Zoom out" onClick={() => zoomBy(-1)} disabled={zoom <= minZoom}>−</button>
          <output aria-label="Zoom level">{Number(percent.toFixed(percent < 1 ? 2 : 1))}%</output>
          <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1)} disabled={zoom >= maxZoom}>+</button>
          <button type="button" onClick={() => setCamera(null)} title="Fit to view (0)">Fit</button>
        </div>
      </div>
    </div>
  );
}
