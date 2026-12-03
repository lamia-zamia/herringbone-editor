import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Rect } from '../core/rgba-image';
import type { ArtworkPreviewDisplay, ArtworkPreviewProps, EditorExtension } from '../extension-api/editor-extension';
import type { ArtworkSurface, PixelPoint } from './artwork';
import { previewSource } from './artwork-preview-source';
import type { ArtworkEditor } from './useArtworkEditor';
import type { ZoomableCanvasProps } from './ZoomableCanvas';

export const ArtworkPreviewContext = createContext<{
  Preview: NonNullable<EditorExtension['artworkPreview']>;
  workspace: ArtworkPreviewProps['workspace'];
  fileName: string;
  atlas?: ArtworkSurface;
  readAtlasTiles?: ArtworkPreviewProps['readAtlasTiles'];
  contextRevision: number;
} | null>(null);

type ViewportInputs = Pick<ZoomableCanvasProps, 'preview' | 'onVisibleRegion' | 'onPreviewPoint'>;

export function ArtworkPreview({ surface, editor, seed, children }: {
  surface: ArtworkSurface | null;
  editor: ArtworkEditor;
  seed?: number;
  children: (display: ArtworkPreviewDisplay | undefined, viewport: ViewportInputs) => ReactNode;
}) {
  const host = useContext(ArtworkPreviewContext);
  const [viewport, setViewport] = useState<{ region: Rect; zoom: number }>();
  const onVisibleRegion = useCallback((region: Rect, zoom: number) => setViewport({ region, zoom }), []);
  const brush = useRef<PixelPoint | undefined>(undefined);
  const onPreviewPoint = useCallback((point: PixelPoint) => { brush.current = point; }, []);
  const readBrushPoint = useCallback(() => brush.current, []);
  const workspace = host?.workspace;
  const source = useMemo(() => workspace && surface ? previewSource(surface, editor.artwork, workspace === 'atlas') : null,
    [workspace, surface, editor.artwork]);
  const atlas = host?.atlas;
  const atlasSource = useMemo(() => atlas && previewSource(atlas, editor.artwork), [atlas, editor.artwork]);
  if (!host) return children(undefined, {});
  const { Preview, fileName, readAtlasTiles, contextRevision } = host;
  return <Preview foreground={editor.colour} workspace={host.workspace} seed={seed} source={source} atlasSource={atlasSource} readAtlasTiles={readAtlasTiles}
    fileName={fileName} contextRevision={contextRevision} visibleRegion={viewport?.region ?? null} zoom={viewport?.zoom ?? 1}
    strokeActive={editor.strokeActive} readBrushPoint={readBrushPoint}>
    {(display) => children(display, { preview: display, onVisibleRegion, onPreviewPoint })}
  </Preview>;
}
