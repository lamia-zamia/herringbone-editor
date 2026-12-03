import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { EditorExtension, PaintColourTarget, PaintPixelFilter, PaintPixelTransform } from '../extension-api/editor-extension';
import { createDocumentStore, EMPTY_ARTWORK, type DocumentStore } from './document-state';
import { useExtensionHost, type RegisteredTool } from './useExtensionHost';

export const ARTWORK_TOOLS = {
  inspect: { label: 'Inspect', shortcut: 'V', icon: 'mouse-pointer-2' },
  pencil: { label: 'Pencil', shortcut: 'B', icon: 'pencil' },
  eraser: { label: 'Eraser', shortcut: 'E', icon: 'eraser' },
  fill: { label: 'Fill', shortcut: 'G', icon: 'paint-bucket' },
  eyedropper: { label: 'Eyedropper', shortcut: 'I', icon: 'pipette' },
  select: { label: 'Marquee', shortcut: 'M', icon: 'square-dashed' },
} as const;

export type BuiltInTool = keyof typeof ARTWORK_TOOLS;
export type ArtworkTool = BuiltInTool | RegisteredTool;

export const BUILT_IN_TOOLS: readonly BuiltInTool[] = ['inspect', 'pencil', 'eraser', 'fill', 'eyedropper', 'select'];
const SHORTCUT_TO_TOOL = new Map(BUILT_IN_TOOLS.map((name) => [ARTWORK_TOOLS[name].shortcut.toLowerCase(), name]));

export function useArtworkEditor(extensions: readonly EditorExtension[], extensionRevision: number, hostedStore?: DocumentStore, active = true) {
  const [store] = useState(() => hostedStore ?? createDocumentStore());
  const { dispatch, subscribe, getState } = store;
  const state = useSyncExternalStore(subscribe, getState);
  const { session } = state;
  const extensionHost = useExtensionHost(extensions, session, store, extensionRevision);
  const [tool, setTool] = useState<ArtworkTool>('inspect');
  const [paintColours, setPaintColours] = useState<Record<PaintColourTarget, {
    colour: number; accepts?: PaintPixelFilter; transform?: PaintPixelTransform;
  }>>({
    foreground: { colour: 0x000000ff }, secondary: { colour: 0xffffffff },
  });
  const [recentColours, setRecentColours] = useState<readonly number[]>([]);

  const setPaintColour = useCallback((target: PaintColourTarget, colour: number, accepts?: PaintPixelFilter, transform?: PaintPixelTransform) => {
    if (!Number.isInteger(colour) || colour < 0 || colour > 0xffffffff) throw new RangeError('Paint colour must be a packed unsigned RGBA value.');
    setPaintColours((current) => current[target].colour === colour && current[target].accepts === accepts && current[target].transform === transform
      ? current : { ...current, [target]: { colour, accepts, transform } });
  }, []);

  const swapColours = useCallback(() => {
    setPaintColours(({ foreground, secondary }) => ({ foreground: secondary, secondary: foreground }));
  }, []);

  const rememberPaintColour = (colour: number) => {
    setRecentColours((current) => current[0] === colour
      ? current : [colour, ...current.filter((recent) => recent !== colour).slice(0, 5)]);
  };

  useEffect(() => {
    if (!active) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open]') || event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
      if (event.key === 'Escape') dispatch({ type: 'select', selection: null });
      if (event.altKey) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        dispatch({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      } else {
        const nextTool = SHORTCUT_TO_TOOL.get(key);
        if (nextTool) setTool(nextTool);
        if (key === 'x' && !event.repeat) swapColours();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [active, dispatch, swapColours]);

  return {
    session,
    artwork: session?.current.artwork ?? EMPTY_ARTWORK,
    store,
    extensionHost,
    strokeActive: state.stroke !== null,
    selection: state.selection,
    canUndo: state.undo.length > 0 || (state.stroke !== null && state.stroke.before !== session?.current),
    canRedo: state.redo.length > 0 && (!state.stroke || state.stroke.before === session?.current),
    dispatch,
    tool,
    setTool,
    colour: paintColours.foreground.colour,
    secondaryColour: paintColours.secondary.colour,
    paintColours,
    setPaintColour,
    swapColours,
    recentColours,
    rememberPaintColour,
  };
}

export type ArtworkEditor = ReturnType<typeof useArtworkEditor>;
