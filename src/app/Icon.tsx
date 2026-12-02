const paths = {
  blocks: 'M3 9h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7z',
  'panel-left': 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm5 0v16',
  'panel-right': 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm11 0v16',
  'panels-top-left': 'M3 4h12v12H3zM9 8h12v12H9',
  'mouse-pointer-2': 'm4 4 15 6-6 3-3 6L4 4Z',
  pencil: 'm13.5 6.5 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4L4.5 15.5 4 20Z',
  eraser: 'M7.5 17.5 3 13l9.5-9.5 7 7-9 9H7.5l-2-2m2-9 7 7m-5 4h11',
  'paint-bucket': 'm7 3 9 9-7.5 7.5L2 13l7-7m-5 8h9m6 0c-1 2-2.5 3.5-2.5 5a2.5 2.5 0 0 0 5 0c0-1.5-1.5-3-2.5-5Z',
  pipette: 'm14 7 3 3M3 21l2.5-.5 10-10-3-3-10 10L3 21Zm10-15 1-1 1 1 2-2a2 2 0 0 1 3 3l-2 2 1 1-1 1',
  'square-dashed': 'M3 7V4h3m4 0h4m4 0h3v3m0 3v4m0 3v3h-3m-4 0h-4m-4 0H3v-3m0-3v-4',
  'undo-2': 'M8 5 3 10l5 5m-5-5h12a5 5 0 0 1 0 10h-2',
  'redo-2': 'm16 5 5 5-5 5m5-5H9a5 5 0 0 0 0 10h2',
  ellipsis: 'M4 12h1m6 0h1m6 0h1',
  palette: 'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.5H18a3 3 0 0 0 3-3 9 9 0 0 0-9-9ZM7 12h.01M9 8h.01M13 7h.01M17 10h.01',
  x: 'm6 6 12 12M18 6 6 18',
  layers: 'm3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5m-18 4 9 5 9-5',
  scan: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
} as const;

export function Icon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg className="editor-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}
