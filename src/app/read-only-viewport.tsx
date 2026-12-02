import { ZoomableCanvas, type ZoomableCanvasProps } from './ZoomableCanvas';

export type { Camera } from './working-session';

const emptySurface = { width: 1, height: 1, placements: [] };
const noOutlines = [] as const;

export interface ReadOnlyViewportProps extends Pick<ZoomableCanvasProps,
  'label' | 'idleReadout' | 'focusPoint' | 'initialCamera' | 'maxZoom' | 'zoomScale' | 'onCameraChange' |
  'onVisibleRegion' | 'onPreviewPoint' | 'onInspectPoint'> {
  readonly viewSize: NonNullable<ZoomableCanvasProps['viewSize']>;
  readonly preview?: Pick<NonNullable<ZoomableCanvasProps['preview']>, 'layers' | 'canvasControls' | 'status' | 'centerOn'>;
}

export function ReadOnlyViewport(props: ReadOnlyViewportProps) {
  return <ZoomableCanvas {...props} surface={emptySurface} outlines={noOutlines} readOnly />;
}
