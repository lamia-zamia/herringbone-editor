import { Button, Disclosure } from './controls';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { ArtworkPreviewDisplay, PixelInspectionField } from '../extension-api/editor-extension';
import { isRgbaImage, rectContains, type Rect } from '../core/rgba-image';
import { pixelOffset, readColour, tileArtwork, type ArtworkPlacement, type ArtworkSurface, type PixelPoint } from './artwork';
import { ArtworkCanvas, artworkOverlayPaths, indexRects, pointerPosition, sourcePixel, type Outline } from './ArtworkCanvas';
import { Icon } from './Icon';
import type { ArtworkEditor } from './useArtworkEditor';
import type { Camera } from './working-session';
import './canvas-viewport.css';

const MAX_DISPLAY_SIDE = 16384;
const MIN_ZOOM = 1 / 32;
const MAX_ZOOM = 64;
const ZOOM_STEPS: readonly number[] = [MIN_ZOOM, 1 / 16, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, MAX_ZOOM, 96, 128];
const noMarks = new Map();

export interface ZoomableCanvasProps {
  surface: ArtworkSurface | null;
  viewSize?: Pick<ArtworkSurface, 'width' | 'height'>;
  editor?: ArtworkEditor;
  preview?: ArtworkPreviewDisplay;
  outlines: readonly Outline[];
  controls?: ReactNode;
  tileOutlineControl?: { visible: boolean; onChange: (visible: boolean) => void };
  label: string;
  idleReadout: string;
  readOnly?: boolean;
  tileCheckerboard?: boolean;
  onInspect?: (placement: ArtworkPlacement) => void;
  onInspectPoint?: (point: PixelPoint) => void;
  focusPoint?: PixelPoint;
  initialCamera?: Camera | null;
  maxZoom?: number;
  zoomScale?: number;
  onCameraChange?: (camera: Camera | null) => void;
  onVisibleRegion?: (region: Rect, zoom: number) => void;
  onPreviewPoint?: (point: PixelPoint) => void;
}

interface PanGesture {
  readonly pointerId: number;
  readonly start: PixelPoint;
  readonly camera: Camera;
}

export function ZoomableCanvas({
  surface, viewSize, editor, preview, outlines, controls, tileOutlineControl, label, idleReadout, readOnly = false, tileCheckerboard = false, onInspect, onInspectPoint, focusPoint, onVisibleRegion, onPreviewPoint, initialCamera = null, onCameraChange, maxZoom: zoomLimit, zoomScale = 1,
}: ZoomableCanvasProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const spaceHeld = useRef(false);
  const pointerInside = useRef(false);
  const pan = useRef<PanGesture | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState(initialCamera);
  const persistedCamera = useRef(initialCamera);
  useLayoutEffect(() => {
    if (camera === persistedCamera.current) return;
    persistedCamera.current = camera;
    onCameraChange?.(camera);
  }, [camera, onCameraChange]);
  const [panning, setPanning] = useState(false);
  const [hover, setHover] = useState<PixelPoint | null>(null);
  const [picked, setPicked] = useState<PixelPoint | null>(null);
  const [lastFocus, setLastFocus] = useState<PixelPoint | undefined>();
  const [lastNavigation, setLastNavigation] = useState<PixelPoint | undefined>();
  const hasSurface = surface !== null;
  const hasControls = Boolean(controls || preview?.canvasControls || tileOutlineControl);
  const width = viewSize?.width ?? surface?.width ?? 1;
  const height = viewSize?.height ?? surface?.height ?? 1;
  const placements = surface?.placements;
  const clearedAreas = surface?.clearedAreas;
  const findPlacement = useMemo(() => indexRects(placements ?? [], ({ rect }) => rect), [placements]);
  const findClearedArea = useMemo(() => clearedAreas && indexRects(clearedAreas, (rect) => rect), [clearedAreas]);
  const { marks, overlaysLimited } = editor?.extensionHost ?? { marks: noMarks, overlaysLimited: false };
  const layers = useMemo(() => preview?.layers?.filter(({ image, bounds }) =>
    bounds.width > 0 && bounds.height > 0 && isRgbaImage(image)), [preview?.layers]);
  const hasPreview = layers !== undefined;
  const { paths, limited } = useMemo(
    () => artworkOverlayPaths(placements ?? [], hasPreview ? noMarks : marks, outlines), [placements, hasPreview, marks, outlines],
  );
  const leftInset = Math.min(58, size.width / 5);
  const rightInset = Math.min(16, size.width / 12);
  const topInset = Math.min(hasControls ? 46 : 16, size.height / 4);
  const bottomInset = Math.min(16, size.height / 8);
  const focus = {
    x: (size.width + leftInset - rightInset) / 2,
    y: (size.height + topInset - bottomInset) / 2,
  };
  const maxZoom = zoomLimit ?? Math.min(MAX_ZOOM, MAX_DISPLAY_SIDE / Math.max(surface?.width ?? 1, surface?.height ?? 1));
  if (lastFocus !== focusPoint) {
    setLastFocus(focusPoint);
    if (focusPoint) {
      setCamera({ zoom: Math.min(16, maxZoom), center: { x: focusPoint.x + 0.5, y: focusPoint.y + 0.5 } });
      setPicked(focusPoint);
      setHover(null);
    }
  }
  const fitRatio = Math.min(
    Math.max(1, size.width - leftInset - rightInset) / width,
    Math.max(1, size.height - topInset - bottomInset) / height,
    maxZoom,
  );
  const fit: Camera = {
    zoom: fitRatio * zoomScale >= 1 ? Math.floor(fitRatio * zoomScale) / zoomScale : fitRatio,
    center: { x: width / 2, y: height / 2 },
  };
  const minZoom = Math.min(MIN_ZOOM, fit.zoom / 4);
  const activeCamera = camera ?? fit;
  const zoom = Math.min(maxZoom, activeCamera.zoom);
  if (lastNavigation !== preview?.centerOn) {
    setLastNavigation(preview?.centerOn);
    if (preview?.centerOn) {
      setCamera({ zoom, center: preview.centerOn });
      setHover(null);
    }
  }
  const left = focus.x - activeCamera.center.x * zoom;
  const top = focus.y - activeCamera.center.y * zoom;
  const visibleX = -left / zoom;
  const visibleY = -top / zoom;
  const visibleWidth = size.width / zoom;
  const visibleHeight = size.height / zoom;
  useEffect(() => {
    if (hasSurface && visibleWidth > 0 && visibleHeight > 0) {
      onVisibleRegion?.({ x: visibleX, y: visibleY, width: visibleWidth, height: visibleHeight }, zoom);
    }
  }, [hasSurface, visibleX, visibleY, visibleWidth, visibleHeight, zoom, onVisibleRegion]);

  const viewportPoint = (event: PointerEvent<HTMLDivElement>): PixelPoint => {
    if (event.target instanceof HTMLCanvasElement) return pointerPosition(event.target, event);
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - bounds.left - left) / zoom, y: (event.clientY - bounds.top - top) / zoom };
  };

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
    if (!hasSurface || event.ctrlKey || event.metaKey || event.deltaY === 0 || pan.current || editor?.strokeActive) return;
    if (event.target instanceof Element && event.target.closest('.canvas-options')) return;
    event.preventDefault();
    const bounds = stage.getBoundingClientRect();
    zoomBy(event.deltaY > 0 ? -1 : 1, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  });

  useLayoutEffect(() => {
    const stage = viewport.current;
    if (!stage) return;
    const updateSize = ({ width, height }: Pick<DOMRectReadOnly, 'width' | 'height'>) => {
      setSize((current) => current.width === width && current.height === height ? current : { width, height });
    };
    updateSize(stage.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => {
      if (entry) updateSize(entry.contentRect);
    });
    observer.observe(stage);

    const handleWheel = (event: WheelEvent) => wheel(event, stage);
    const keyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
      if ((!pointerInside.current && !stage.contains(document.activeElement)) || !stage.getClientRects().length) return;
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

  if (!surface && !hasControls) return null;

  const start = (event: PointerEvent<HTMLDivElement>) => {
    const stage = event.currentTarget;
    const primary = event.button === 0;
    if (primary || event.button === 1) stage.focus({ preventScroll: true });
    if (event.button === 1 || (primary && spaceHeld.current)) {
      event.preventDefault();
      event.stopPropagation();
      if (pan.current || editor?.strokeActive) return;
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

    if (primary && preview && (readOnly || editor?.tool === 'inspect')) setPicked(viewportPoint(event));
    const inspect = primary && !event.altKey && onInspectPoint && (readOnly || editor?.tool === 'inspect');
    if (inspect) {
      const point = sourcePixel(viewportPoint(event));
      if (rectContains({ x: 0, y: 0, width, height }, point.x, point.y)) {
        onInspectPoint(point);
        if (editor?.extensionHost.hasPixelInspector) setPicked(point);
      }
    }
    if (readOnly || inspect) event.stopPropagation();
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = pan.current;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      if (!(event.target instanceof Element && event.target.closest('.canvas-options'))) {
        const point = viewportPoint(event);
        onPreviewPoint?.(point);
        setHover(point);
      }
      return;
    }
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
  let inspection: readonly PixelInspectionField[] = [];
  const position = hover ?? picked;
  const point = position && sourcePixel(position);
  const placement = point && !preview?.readOnly ? findPlacement(point) : undefined;
  if (surface && editor && point && !preview?.readOnly && rectContains({ x: 0, y: 0, width, height }, point.x, point.y)) {
    const image = placement ? tileArtwork(editor.artwork, placement.tile)
      : findClearedArea?.(point) ? undefined : surface.background;
    const local = placement ? { x: point.x - placement.rect.x, y: point.y - placement.rect.y } : point;
    const offset = image && rectContains({ x: 0, y: 0, width: image.width, height: image.height }, local.x, local.y)
      ? pixelOffset(image, local) : undefined;
    const sample = image && offset !== undefined ? Array.from(image.pixels.subarray(offset, offset + 4)) : [0, 0, 0, 0];
    readout = 'x ' + point.x + ', y ' + point.y + ' · RGBA ' + sample.join(', ') + (placement ? ' · ' + placement.tile.id : '');
    if (placement && image && offset !== undefined) {
      inspection = editor.extensionHost.inspectPixel(placement.tile, local.x, local.y, readColour(image.pixels, offset));
    }
  }
  if (position && layers) {
    const layer = layers.find(({ bounds, inspectPixel }) => inspectPixel && rectContains(bounds, position.x, position.y));
    if (layer?.inspectPixel) {
      const { bounds, image } = layer;
      const displayPoint = sourcePixel({
        x: (position.x - bounds.x) * image.width / bounds.width,
        y: (position.y - bounds.y) * image.height / bounds.height,
      });
      inspection = [...layer.inspectPixel(displayPoint), ...inspection];
    }
  }

  const percent = zoom * zoomScale * 100;
  return (
    <div className="image-view">
      <div className="canvas-viewport" ref={viewport} role="group" aria-label="Canvas viewport" tabIndex={0}
        data-panning={panning}
        onPointerEnter={() => { pointerInside.current = true; }}
        onPointerLeave={() => { pointerInside.current = false; setHover(null); }}
        onPointerDownCapture={(event) => {
          if (!surface || event.target instanceof Element && event.target.closest('.canvas-options')) return;
          onPreviewPoint?.(viewportPoint(event));
          start(event);
        }} onPointerMove={surface ? move : undefined} onPointerUp={stop}
        onPointerCancel={stop} onLostPointerCapture={stop}
        onAuxClick={(event) => { if (event.button === 1) event.preventDefault(); }}>
        {surface && <div className="canvas-world" data-tile-checkerboard={tileCheckerboard} style={{
          left, top,
          visibility: size.width && size.height ? 'visible' : 'hidden',
        }}>
          {tileCheckerboard && surface.placements.map(({ rect }) => (
            <div key={rect.x + ':' + rect.y} className="pixel-canvas canvas-tile-background" aria-hidden="true"
              style={{ left: rect.x * zoom, top: rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom }} />
          ))}
          <ArtworkCanvas surface={surface} viewSize={viewSize} layers={layers} keepSource={preview?.keepSource} blendWithSource={preview?.blendWithSource}
            sourceHighlight={preview && hover && placement ? point ?? undefined : undefined}
            editor={editor} readOnly={readOnly} zoom={zoom} paths={paths} label={label} findPlacement={findPlacement}
            onInspect={onInspect} onPickPixel={preview || editor?.extensionHost.hasPixelInspector ? setPicked : undefined} />
          {preview?.annotations && <div className="artwork-annotations" aria-hidden="true">{preview.annotations}</div>}
        </div>}
        {hasControls && <div className="canvas-options">
          {controls}
          {preview?.canvasControls}
          {tileOutlineControl && <Button className="viewport-icon-button" aria-label="Tile outlines"
            title="Tile outlines" aria-pressed={tileOutlineControl.visible}
            onClick={() => tileOutlineControl.onChange(!tileOutlineControl.visible)}><Icon name="square-dashed" /></Button>}
        </div>}
        <div className="canvas-preview-status" role="status">
          {preview?.status && <div>{preview.status}</div>}
          {!hasPreview && (limited || overlaysLimited) && <div>Extension overlay limit reached. Some marks are hidden.</div>}
        </div>
      </div>
      <div className="canvas-footer">
        <span className="pixel-readout" title={readout}>{readout}</span>
        {inspection[0] && <span className="pixel-inspection-summary" title={inspection.map(({ label, value }) => `${label} · ${value}`).join('\n')}>
          {inspection[0].value}
        </span>}
        {picked && inspection.length > 0 && <Disclosure className="pixel-inspection" label="Pixel details">
          <dl aria-label="Pixel details">
            {inspection.map(({ label, value }, index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </Disclosure>}
        {surface && <div className="canvas-zoom" aria-label="Canvas zoom">
          <Button aria-label="Zoom out" onClick={() => zoomBy(-1)} disabled={zoom <= minZoom}>−</Button>
          <output aria-label="Zoom level">{Number(percent.toFixed(percent < 1 ? 2 : 1))}%</output>
          <Button aria-label="Zoom in" onClick={() => zoomBy(1)} disabled={zoom >= maxZoom}>+</Button>
          <Button onClick={() => setCamera(null)} title="Fit to view (0)">Fit</Button>
        </div>}
      </div>
    </div>
  );
}
