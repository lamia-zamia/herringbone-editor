import { useCallback, useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react';
import { blitImage, rectContains, type Rect, type RgbaImage } from '../core/rgba-image';
import type { ArtworkPreviewLayer, OverlayMark, PixelToolStroke } from '../extension-api/editor-extension';
import { linePixels, pixelOffset, readColour, tileArtwork, type Artwork, type ArtworkPlacement, type ArtworkSurface, type PixelPoint } from './artwork';
import { EMPTY_ARTWORK } from './document-state';
import { context2d, displayImageData } from './paint-image';
import { PreviewLayerCanvas } from './PreviewLayerCanvas';
import type { ArtworkEditor } from './useArtworkEditor';

export interface Outline {
  readonly rect: Rect;
  readonly colour: string;
  readonly lineWidth: number;
  readonly fill?: boolean;
}

interface ArtworkCanvasProps {
  readonly surface: ArtworkSurface;
  readonly viewSize?: Pick<ArtworkSurface, 'width' | 'height'>;
  readonly editor?: ArtworkEditor;
  readonly keepSource?: boolean;
  readonly blendWithSource?: boolean;
  readonly layers?: readonly ArtworkPreviewLayer[];
  readonly sourceHighlight?: PixelPoint;
  readonly readOnly?: boolean;
  readonly zoom: number;
  readonly label: string;
  readonly paths: ReturnType<typeof artworkOverlayPaths>['paths'];
  readonly findPlacement: FindPlacement;
  readonly onInspect?: (placement: ArtworkPlacement) => void;
  readonly onPickPixel?: (point: PixelPoint) => void;
}

type Gesture = {
  readonly canvas: HTMLCanvasElement;
  readonly pointerId: number;
  readonly button: 0 | 2;
} & ({
  readonly tool: 'stroke';
  point: PixelPoint;
  timer?: number;
} | {
  readonly tool: 'select';
  readonly placement: ArtworkPlacement;
  readonly anchor: PixelPoint;
});

const rectanglePath = ({ x, y, width, height }: Rect, offsetX = 0, offsetY = 0) => `M${x + offsetX},${y + offsetY}h${width}v${height}h${-width}Z`;
const BATCH_DRAW_THRESHOLD = 1024;
const MAX_DRAWN_EXTENSION_MARKS = 16_384;

export function artworkOverlayPaths(
  placements: readonly ArtworkPlacement[], marks: ReadonlyMap<string, readonly OverlayMark[]>, outlines: readonly Outline[],
) {
  const groups: { colour: string; lineWidth: number; fill: boolean; paths: string[] }[] = [];
  const addPath = (path: string, colour: string, lineWidth: number, fill = false) => {
    const last = groups.at(-1);
    if (last?.colour === colour && last.lineWidth === lineWidth && last.fill === fill) {
      last.paths.push(path);
    } else {
      groups.push({ colour, lineWidth, fill, paths: [path] });
    }
  };
  let limited = false;
  if (marks.size > 0) {
    let markCount = 0;
    placementLoop: for (const { tile, rect } of placements) {
      const tileMarks = marks.get(tile.id);
      if (!tileMarks) continue;
      for (const mark of tileMarks) {
        if (markCount === MAX_DRAWN_EXTENSION_MARKS) {
          limited = true;
          break placementLoop;
        }
        addPath(rectanglePath(mark.rect, rect.x, rect.y), mark.colour, 2, mark.fill);
        markCount++;
      }
    }
  }
  for (const { rect, colour, lineWidth, fill } of outlines) addPath(rectanglePath(rect), colour, lineWidth, fill);
  return { paths: groups.map(({ colour, lineWidth, fill, paths }) => ({ colour, lineWidth, fill, path: paths.join('') })), limited };
}

type FindPlacement = (point: PixelPoint) => ArtworkPlacement | undefined;

export function indexRects<Item>(items: readonly Item[], boundsOf: (item: Item) => Rect): (point: PixelPoint) => Item | undefined {
  if (items.length < 128) return ({ x, y }) => items.find((item) => rectContains(boundsOf(item), x, y));
  const cellSize = items.reduce((size, item) => {
    const { width, height } = boundsOf(item);
    return Math.max(size, width, height);
  }, 1);
  const cells = new Map<string, Item[]>();
  for (const item of items) {
    const { x, y, width, height } = boundsOf(item);
    for (let row = Math.floor(y / cellSize); row <= Math.floor((y + height - 1) / cellSize); row++) {
      for (let column = Math.floor(x / cellSize); column <= Math.floor((x + width - 1) / cellSize); column++) {
        const key = column + ',' + row;
        const cell = cells.get(key);
        if (cell) cell.push(item);
        else cells.set(key, [item]);
      }
    }
  }
  return ({ x, y }) => cells.get(Math.floor(x / cellSize) + ',' + Math.floor(y / cellSize))
    ?.find((item) => rectContains(boundsOf(item), x, y));
}

export function pointerPosition(canvas: HTMLCanvasElement, { clientX, clientY }: Pick<PointerEvent, 'clientX' | 'clientY'>): PixelPoint {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: (clientX - bounds.left) * canvas.width / bounds.width,
    y: (clientY - bounds.top) * canvas.height / bounds.height,
  };
}

export const sourcePixel = ({ x, y }: PixelPoint): PixelPoint => ({ x: Math.floor(x), y: Math.floor(y) });

function localPoint({ x, y }: PixelPoint, rect: Rect): PixelPoint {
  return { x: x - rect.x, y: y - rect.y };
}

function selectionRect(anchor: PixelPoint, point: PixelPoint, bounds: Rect): Rect {
  const x = Math.max(0, Math.min(bounds.width - 1, point.x));
  const y = Math.max(0, Math.min(bounds.height - 1, point.y));
  return { x: Math.min(anchor.x, x), y: Math.min(anchor.y, y), width: Math.abs(anchor.x - x) + 1, height: Math.abs(anchor.y - y) + 1 };
}

function drawArtwork(canvas: HTMLCanvasElement, surface: ArtworkSurface, artwork: Artwork, previous: Artwork | null, guidesOnly: boolean): void {
  const context = context2d(canvas);
  const { background, width, height, placements } = surface;
  if (guidesOnly && background) {
    context.putImageData(displayImageData(background), 0, 0);
    for (const { x, y, width, height } of [...(surface.clearedAreas ?? []), ...placements.map(({ rect }) => rect)]) {
      context.clearRect(x, y, width, height);
    }
    return;
  }
  const changes = previous && !background && placements.length >= BATCH_DRAW_THRESHOLD
    ? placements.filter(({ tile }) => tileArtwork(artwork, tile) !== tileArtwork(previous, tile))
    : null;
  if (!background && (changes?.length ?? placements.length) >= BATCH_DRAW_THRESHOLD) {
    const data = context.createImageData(width, height);
    const image = { width, height, pixels: new Uint8Array(data.data.buffer) };
    for (const { tile, rect } of placements) {
      blitImage(image, tileArtwork(artwork, tile), rect.x, rect.y);
    }
    context.putImageData(data, 0, 0);
    return;
  }
  if (!previous) {
    if (background) {
      context.putImageData(displayImageData(background), 0, 0);
      for (const { x, y, width, height } of surface.clearedAreas ?? []) context.clearRect(x, y, width, height);
    } else {
      context.clearRect(0, 0, width, height);
    }
  }
  const images = new Map<RgbaImage, ImageData>();
  for (const { tile, rect } of changes ?? placements) {
    const image = tileArtwork(artwork, tile);
    if (!changes && (previous ? image === tileArtwork(previous, tile) : background && image === tile.pixels)) continue;
    let data = images.get(image);
    if (!data) {
      data = displayImageData(image);
      images.set(image, data);
    }
    context.putImageData(data, rect.x, rect.y);
  }
}

export function ArtworkCanvas({ surface, viewSize, editor, layers, keepSource, blendWithSource, sourceHighlight, readOnly, zoom, label, paths, findPlacement, onInspect, onPickPixel }: ArtworkCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastDraw = useRef<{ surface: ArtworkSurface; artwork: Artwork; guidesOnly: boolean } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const artwork = editor?.artwork ?? EMPTY_ARTWORK;
  const dispatch = editor?.dispatch;
  const selection = editor?.selection;
  const tool = editor?.tool;
  const documentId = editor?.session?.id;
  const strokeActive = editor?.strokeActive;
  const { width, height } = surface;

  const finishGesture = useCallback(() => {
    const active = gesture.current;
    if (!active) return;
    gesture.current = null;
    if (active.tool === 'stroke') {
      window.clearInterval(active.timer);
      dispatch?.({ type: 'finish' });
    }
    if (active.canvas.hasPointerCapture(active.pointerId)) active.canvas.releasePointerCapture(active.pointerId);
  }, [dispatch]);

  useLayoutEffect(() => {
    window.addEventListener('blur', finishGesture);
    return () => {
      window.removeEventListener('blur', finishGesture);
      finishGesture();
    };
  }, [finishGesture, documentId, readOnly, surface, tool]);

  useLayoutEffect(() => {
    if (!strokeActive && gesture.current?.tool === 'stroke') finishGesture();
  }, [finishGesture, strokeActive]);

  const guidesOnly = Boolean(keepSource && !blendWithSource && layers !== undefined);
  useLayoutEffect(() => {
    if (!canvasRef.current) return;
    const previous = lastDraw.current;
    if (guidesOnly && previous?.surface === surface && previous.guidesOnly) return;
    drawArtwork(canvasRef.current, surface, artwork, previous?.surface === surface && !previous.guidesOnly ? previous.artwork : null, guidesOnly);
    lastDraw.current = { surface, artwork, guidesOnly };
  }, [surface, artwork, guidesOnly]);
  const previewClip = useMemo(() => keepSource && surface.placements.length > 0
    ? 'path("' + surface.placements.map(({ rect }) =>
      rectanglePath({ x: rect.x * zoom, y: rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom })).join('') + '")'
    : undefined, [keepSource, surface, zoom]);

  const selectionPath = useMemo(() => {
    if (!selection || readOnly) return '';
    return surface.placements.filter(({ tile }) => tile.id === selection.tileId).map(({ rect }) =>
      rectanglePath(selection.rect, rect.x, rect.y),
    ).join('');
  }, [surface, selection, readOnly]);
  const brushTile = !readOnly && layers && editor?.strokeActive && sourceHighlight && findPlacement(sourceHighlight);
  let brushFill = 'none';
  if (brushTile && sourceHighlight) {
    const image = tileArtwork(artwork, brushTile.tile);
    const sample = readColour(image.pixels, pixelOffset(image, localPoint(sourceHighlight, brushTile.rect)));
    brushFill = '#' + sample.toString(16).padStart(8, '0');
  }

  const isOnCanvas = ({ x, y }: PixelPoint) => x >= 0 && x < width && y >= 0 && y < height;
  const resolveTarget = (point: PixelPoint) => isOnCanvas(point) ? findPlacement(point) : undefined;

  const updateGesture = (active: Gesture, point: PixelPoint) => {
    if (active.tool === 'stroke') {
      const previous = active.point;
      active.point = point;
      if (previous.x !== point.x || previous.y !== point.y) {
        const targets = new Map<ArtworkPlacement['tile'], PixelPoint[]>();
        for (const displayPoint of linePixels(previous, point)) {
          const placement = resolveTarget(displayPoint);
          if (!placement) continue;
          const { tile, rect } = placement;
          const local = localPoint(displayPoint, rect);
          const points = targets.get(tile);
          if (points) points.push(local);
          else targets.set(tile, [local]);
        }
        if (targets.size) dispatch?.({ type: 'stroke-drag', targets });
      }
      return;
    }
    const { placement: { tile, rect }, anchor } = active;
    const visible = { x: Math.max(0, Math.min(width - 1, point.x)), y: Math.max(0, Math.min(height - 1, point.y)) };
    dispatch?.({ type: 'select', selection: { tileId: tile.id, rect: selectionRect(anchor, localPoint(visible, rect), rect) } });
  };

  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!editor || readOnly || (event.button !== 0 && event.button !== 2) || gesture.current) return;
    const { paintColours, tool, dispatch, setPaintColour, rememberPaintColour, extensionHost, settingsFor } = editor;
    const secondary = event.button === 2;
    const sampling = event.altKey || tool === 'eyedropper';
    const pixelTool = typeof tool === 'object' && 'pixelTool' in tool ? tool : undefined;
    if (secondary && !sampling && !pixelTool && tool !== 'pencil' && tool !== 'fill' && tool !== 'eraser') return;
    const position = pointerPosition(event.currentTarget, event);
    const point = sourcePixel(position);
    const placement = resolveTarget(point);
    if (!placement) {
      if (tool === 'select' && !sampling) dispatch({ type: 'select', selection: null });
      return;
    }
    const { tile, rect } = placement;
    const local = localPoint(point, rect);
    if (sampling) {
      const image = tileArtwork(artwork, tile);
      const sample = readColour(image.pixels, pixelOffset(image, local));
      setPaintColour(secondary ? 'secondary' : 'foreground', sample);
      onPickPixel?.(position);
      return;
    }
    const paintColour = tool === 'eraser' ? 0 : paintColours[secondary ? 'secondary' : 'foreground'];
    const pointer = { canvas: event.currentTarget, pointerId: event.pointerId, button: event.button } as const;
    const capture = (active: Gesture) => {
      gesture.current = active;
      pointer.canvas.setPointerCapture(pointer.pointerId);
    };
    const stroke = (operation: PixelToolStroke, paint?: boolean) => {
      const active: Gesture = { ...pointer, tool: 'stroke', point };
      capture(active);
      const targets = new Map([[tile, [local]]]);
      dispatch({ type: 'stroke-start', operation, targets, paint });
      const interval = operation.repeatInterval;
      if (interval && Number.isFinite(interval) && interval > 0) {
        active.timer = window.setInterval(() => {
          if (operation.connectedRegion) {
            dispatch({ type: 'stroke-repeat', targets });
            return;
          }
          const target = resolveTarget(active.point);
          if (target) dispatch({ type: 'stroke-repeat', targets: new Map([[target.tile, [localPoint(active.point, target.rect)]]]) });
        }, interval);
      }
    };
    if (typeof tool !== 'string') {
      if ('pixelTool' in tool) {
        const settings = settingsFor?.(tool.extension.id);
        if (!settings) return;
        stroke(tool.pixelTool.begin(settings, secondary ? 'secondary' : 'primary'));
      } else {
        extensionHost.clickTool(tool, tile, local.x, local.y);
      }
    } else if (tool === 'inspect') {
      onInspect?.(placement);
      onPickPixel?.(position);
    } else if (tool === 'fill') {
      rememberPaintColour(paintColour);
      dispatch({ type: 'fill', tile, point: local, colour: paintColour });
    } else if (tool === 'select') {
      const active: Gesture = { ...pointer, tool, placement, anchor: local };
      capture(active);
      updateGesture(active, point);
    } else {
      if (tool === 'pencil') rememberPaintColour(paintColour);
      stroke({ apply: () => paintColour }, true);
    }
  };

  const stop = (event: PointerEvent<HTMLCanvasElement>, useLastPoint: boolean) => {
    const active = gesture.current;
    if (active?.pointerId !== event.pointerId) return;
    if (useLastPoint) updateGesture(active, sourcePixel(pointerPosition(event.currentTarget, event)));
    finishGesture();
  };

  return (
    <div className="artwork-surface" style={{ width: (editor ? width : viewSize?.width ?? width) * zoom,
      height: (editor ? height : viewSize?.height ?? height) * zoom }}
      role={editor ? undefined : 'img'} aria-label={editor ? undefined : label}>
      {editor && <canvas
        ref={canvasRef}
        width={width}
        height={height}
        className="pixel-canvas"
        data-source-hidden={layers !== undefined && !keepSource && !blendWithSource}
        role="img"
        aria-label={label}
        onPointerDown={start}
        onPointerMove={(event) => {
          const active = gesture.current;
          if (active?.pointerId !== event.pointerId) return;
          const buttonMask = active.button === 0 ? 1 : 2;
          if (event.pointerType === 'mouse' && !(event.buttons & buttonMask)) stop(event, false);
          else updateGesture(active, sourcePixel(pointerPosition(event.currentTarget, event)));
        }}
        onPointerUp={(event) => stop(event, true)}
        onPointerCancel={(event) => stop(event, false)}
        onLostPointerCapture={(event) => stop(event, false)}
        onContextMenu={(event) => event.preventDefault()}
      />}
      {layers && <div className="artwork-preview-layers" style={{ clipPath: previewClip }}>
        {layers.map((layer) => <PreviewLayerCanvas key={layer.bounds.x + ':' + layer.bounds.y + ':' + (layer.id ?? '')} layer={layer} zoom={zoom} />)}
      </div>}
      {(paths.length > 0 || selectionPath || sourceHighlight) && (
        <svg className="artwork-overlays" aria-hidden="true" viewBox={`0 0 ${viewSize?.width ?? width} ${viewSize?.height ?? height}`}
          style={viewSize && { width: viewSize.width * zoom, height: viewSize.height * zoom }}>
          {paths.map(({ colour, lineWidth, fill, path }, index) => (
            <path key={index} d={path} fill={fill ? colour : 'none'} stroke={fill ? 'none' : colour}
              strokeWidth={lineWidth} vectorEffect="non-scaling-stroke" />
          ))}
          {sourceHighlight && <path className="artwork-source-cell" fill={brushFill} vectorEffect="non-scaling-stroke"
            d={rectanglePath({ ...sourceHighlight, width: 1, height: 1 })} />}
          {selectionPath && <path className="artwork-selection" d={selectionPath} fill="none" vectorEffect="non-scaling-stroke" />}
        </svg>
      )}
    </div>
  );
}
