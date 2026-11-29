import { useEffect, useEffectEvent, type RefObject } from 'react';

export function usePopoverDismissal(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  close: (restoreFocus: boolean) => void,
  escapeFromOutside = false,
): void {
  const dismiss = useEffectEvent(close);
  useEffect(() => {
    if (!open) return;
    const isInside = (event: Event) => event.target instanceof Node && root.current?.contains(event.target);
    const pointerDown = (event: PointerEvent) => {
      if (!isInside(event)) dismiss(false);
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (!escapeFromOutside && !isInside(event))) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss(true);
    };
    document.addEventListener('pointerdown', pointerDown, true);
    document.addEventListener('keydown', keyDown, true);
    return () => {
      document.removeEventListener('pointerdown', pointerDown, true);
      document.removeEventListener('keydown', keyDown, true);
    };
  }, [escapeFromOutside, open, root]);
}
